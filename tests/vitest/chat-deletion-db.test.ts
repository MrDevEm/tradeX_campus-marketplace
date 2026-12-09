import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import type { RequestHandler } from 'express';

let container: StartedPostgreSqlContainer;
let prisma: PrismaClient;
let deletion: typeof import('../../server/services/chatDeletion.service');
let controller: typeof import('../../server/controllers/chat.controller').chatController;
let buyerId: string;
let sellerId: string;
let outsiderId: string;
let conversationId: string;
let listingId: string;
let messageIds: string[];
let legacyMessageId: string;

async function invoke(handler: RequestHandler, userId: string, body = {}, params: Record<string, string> = { id: conversationId }) {
  let result: { data: any };
  let failure: unknown;
  const res = { status: () => res, json: (value: typeof result) => { result = value; return res; } };
  await handler({ user: { id: userId, fullName: 'Chat Student' }, params, body, header: () => undefined } as never, res as never, error => { failure = error; });
  if (failure) throw failure;
  return result!.data;
}

describe('PostgreSQL chat deletion persistence across sessions and devices', () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    process.env.DATABASE_URL = container.getConnectionUri();
    process.env.NODE_ENV = 'test';
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], { env: process.env, stdio: 'pipe' });
    prisma = (await import('../../server/db/prisma')).prisma;
    deletion = await import('../../server/services/chatDeletion.service');
    controller = (await import('../../server/controllers/chat.controller')).chatController;
    const users = await Promise.all(['buyer', 'seller', 'outsider'].map(name => prisma.user.create({ data: { email: `${name}@mu.edu.et`, fullName: name, status: 'APPROVED' } })));
    [buyerId, sellerId, outsiderId] = users.map(user => user.id);

    // Apply the additive migration over populated tables to verify legacy history survives.
    await prisma.$executeRawUnsafe('ALTER TABLE "ChatMessage" DROP COLUMN "deletedFor"');
    await prisma.$executeRawUnsafe('ALTER TABLE "Conversation" DROP COLUMN "deletedFor"');
    const listing = await prisma.listing.create({ data: { sellerId, title: 'Legacy book', category: 'Books', price: 100, description: 'Legacy', campusSpot: 'Library', images: [] } });
    const legacyConversationId = crypto.randomUUID();
    legacyMessageId = crypto.randomUUID();
    await prisma.$executeRaw`INSERT INTO "Conversation" ("id", "listingId", "buyerId", "sellerId") VALUES (${legacyConversationId}, ${listing.id}, ${buyerId}, ${sellerId})`;
    await prisma.$executeRaw`INSERT INTO "ChatMessage" ("id", "conversationId", "senderId", "text") VALUES (${legacyMessageId}, ${legacyConversationId}, ${buyerId}, 'Legacy message')`;
    const sql = fs.readFileSync('prisma/migrations/20261209105000_persist_chat_deletions/migration.sql', 'utf8');
    for (const statement of sql.split(';').map(value => value.trim()).filter(Boolean)) await prisma.$executeRawUnsafe(statement);
  });

  beforeEach(async () => {
    if (!prisma) return;
    const listing = await prisma.listing.create({ data: { sellerId, title: crypto.randomUUID(), category: 'Books', price: 100, description: 'Test book', campusSpot: 'Library', images: [] } });
    listingId = listing.id;
    const conversation = await prisma.conversation.create({ data: { listingId, buyerId, sellerId } });
    conversationId = conversation.id;
    messageIds = [crypto.randomUUID(), crypto.randomUUID()];
    await prisma.chatMessage.createMany({ data: messageIds.map((id, index) => ({ id, conversationId, senderId: index ? sellerId : buyerId, text: `Message ${index}`, createdAt: new Date(Date.UTC(2026, 0, 1, 10, index)) })) });
  });

  afterAll(async () => { await prisma?.$disconnect(); await container?.stop(); });

  it('migrates populated histories without deleting existing messages', async () => {
    expect(await prisma.chatMessage.findUnique({ where: { id: legacyMessageId } })).toMatchObject({ text: 'Legacy message', deletedFor: [] });
  });

  it('keeps deleted messages absent on repeated reads and independent database connections', async () => {
    await deletion.deleteChatHistory(buyerId, conversationId, messageIds[1]);
    const newDevice = new PrismaClient({ datasources: { db: { url: container.getConnectionUri() } } });
    try {
      expect(await newDevice.chatMessage.findUnique({ where: { id: messageIds[1] } })).toMatchObject({ deletedFor: [buyerId] });
      for (let session = 0; session < 3; session++) {
        const history = await invoke(controller.getMessages, buyerId);
        expect(history.map((message: { id: string }) => message.id)).toEqual([messageIds[0]]);
      }
      expect((await invoke(controller.getMessages, sellerId)).map((message: { id: string }) => message.id)).toEqual(messageIds);
    } finally { await newDevice.$disconnect(); }
  });

  it('filters deleted messages from inbox previews and unread counts', async () => {
    await deletion.deleteChatHistory(buyerId, conversationId, messageIds[1]);
    const inbox = await invoke(controller.getConversations, buyerId);
    const conversation = inbox.find((item: { id: string }) => item.id === conversationId);
    expect(conversation.lastMessage.id).toBe(messageIds[0]);
    expect(conversation.unreadCount).toBe(0);
    expect(conversation.lastMessage).not.toHaveProperty('deletedFor');
  });

  it('clears all existing history while preserving future messages and earlier individual deletions on Undo', async () => {
    await deletion.deleteChatHistory(buyerId, conversationId, messageIds[0]);
    const cleared = await deletion.deleteChatHistory(buyerId, conversationId);
    expect(cleared.messageIds).toEqual([messageIds[1]]);
    expect(await invoke(controller.getMessages, buyerId)).toEqual([]);
    const incoming = await prisma.chatMessage.create({ data: { conversationId, senderId: sellerId, text: 'New message after clear' } });
    expect((await invoke(controller.getMessages, buyerId)).map((message: { id: string }) => message.id)).toEqual([incoming.id]);
    await deletion.restoreChatHistory(buyerId, conversationId, cleared.messageIds);
    expect((await invoke(controller.getMessages, buyerId)).map((message: { id: string }) => message.id)).toEqual([messageIds[1], incoming.id]);
  });

  it('persists inbox deletion and restores it only through explicit Undo', async () => {
    const change = await deletion.deleteChatHistory(buyerId, conversationId, undefined, true);
    expect((await invoke(controller.getConversations, buyerId)).some((item: { id: string }) => item.id === conversationId)).toBe(false);
    expect((await invoke(controller.getConversations, sellerId)).some((item: { id: string }) => item.id === conversationId)).toBe(true);
    await deletion.restoreChatHistory(buyerId, conversationId, change.messageIds, true);
    expect((await invoke(controller.getMessages, buyerId))).toHaveLength(2);
    expect((await invoke(controller.getConversations, buyerId)).some((item: { id: string }) => item.id === conversationId)).toBe(true);
  });

  it('opening a deleted conversation does not resurrect old messages', async () => {
    await deletion.deleteChatHistory(buyerId, conversationId, undefined, true);
    await invoke(controller.createOrGetConversation, buyerId, { listingId });
    expect(await invoke(controller.getMessages, buyerId)).toEqual([]);
  });

  it('keeps deletions independent for each participant', async () => {
    await deletion.deleteChatHistory(buyerId, conversationId, messageIds[0]);
    await deletion.deleteChatHistory(sellerId, conversationId, messageIds[0]);
    await deletion.restoreChatHistory(buyerId, conversationId, [messageIds[0]]);
    expect((await invoke(controller.getMessages, buyerId))).toHaveLength(2);
    expect((await invoke(controller.getMessages, sellerId))).toHaveLength(1);
  });

  it('rejects outsiders and leaves all history unchanged', async () => {
    await expect(deletion.deleteChatHistory(outsiderId, conversationId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(deletion.restoreChatHistory(outsiderId, conversationId, messageIds)).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.chatMessage.count({ where: { conversationId, deletedFor: { isEmpty: true } } })).toBe(2);
  });

  it('does not resurrect a deleted message when an old idempotent send is retried', async () => {
    const body = { text: 'Do not resend after deletion', idempotencyKey: crypto.randomUUID() };
    const message = await invoke(controller.sendMessage, buyerId, body);
    await deletion.deleteChatHistory(buyerId, conversationId, message.id);
    await expect(invoke(controller.sendMessage, buyerId, body)).rejects.toMatchObject({ statusCode: 409, code: 'MESSAGE_DELETED' });
    expect(await prisma.chatMessage.count({ where: { conversationId, idempotencyKey: body.idempotencyKey } })).toBe(1);
    expect((await invoke(controller.getMessages, buyerId)).some((item: { id: string }) => item.id === message.id)).toBe(false);
  });
});
