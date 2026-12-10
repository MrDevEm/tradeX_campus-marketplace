import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';

async function lockConversation(tx: Prisma.TransactionClient, conversationId: string, userId: string) {
  // Serialize delete/clear/restore operations so Undo only restores this operation's messages.
  await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${conversationId} FOR UPDATE`;
  const conversation = await tx.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation) throw new AppError('Conversation not found.', 404, 'NOT_FOUND');
  if (conversation.buyerId !== userId && conversation.sellerId !== userId) {
    throw new AppError('Access to this conversation is forbidden.', 403, 'FORBIDDEN');
  }
}

export async function deleteChatHistory(userId: string, conversationId: string, messageId?: string, hideConversation = false) {
  return prisma.$transaction(async tx => {
    await lockConversation(tx, conversationId, userId);
    if (messageId && !await tx.chatMessage.findFirst({ where: { id: messageId, conversationId }, select: { id: true } })) {
      throw new AppError('Message not found in this conversation.', 404, 'NOT_FOUND');
    }
    const messages = await tx.chatMessage.findMany({
      where: { conversationId, ...(messageId ? { id: messageId } : {}), NOT: { deletedFor: { has: userId } } },
      select: { id: true },
    });
    const messageIds = messages.map(message => message.id);
    if (messageIds.length) {
      await tx.chatMessage.updateMany({
        where: { conversationId, ...(messageId ? { id: messageId } : {}), NOT: { deletedFor: { has: userId } } },
        data: { deletedFor: { push: userId } },
      });
    }
    if (hideConversation) {
      await tx.conversation.updateMany({
        where: { id: conversationId, NOT: { deletedFor: { has: userId } } },
        data: { deletedFor: { push: userId } },
      });
    }
    return { conversationId, messageIds, conversationDeleted: hideConversation };
  });
}

export async function restoreChatHistory(userId: string, conversationId: string, messageIds: string[], restoreConversation = false) {
  return prisma.$transaction(async tx => {
    await lockConversation(tx, conversationId, userId);
    const restorable = await tx.chatMessage.findMany({
      where: { conversationId, id: { in: messageIds }, deletedFor: { has: userId } },
      select: { id: true },
    });
    const restoredIds = restorable.map(message => message.id);
    // Remove only the requesting user's deletion marker, never the other participant's.
    if (restoredIds.length) {
      await tx.$executeRaw`UPDATE "ChatMessage" SET "deletedFor" = array_remove("deletedFor", ${userId})
        WHERE "conversationId" = ${conversationId} AND "id" = ANY(${restoredIds}::text[])`;
    }
    if (restoreConversation) {
      await tx.$executeRaw`UPDATE "Conversation" SET "deletedFor" = array_remove("deletedFor", ${userId}) WHERE "id" = ${conversationId}`;
    }
    return { conversationId, messageIds: restoredIds, conversationDeleted: false, restored: true };
  });
}
