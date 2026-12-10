import { beforeEach, describe, expect, it, vi } from 'vitest';

const { tx, database, broadcast } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(), $executeRaw: vi.fn(),
    conversation: { findUnique: vi.fn(), updateMany: vi.fn() },
    chatMessage: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  };
  return { tx, database: { $transaction: vi.fn() }, broadcast: vi.fn() };
});
vi.mock('../../server/db/prisma.ts', () => ({ prisma: database }));
vi.mock('../../server/realtime/gateway.ts', () => ({ broadcastToUser: broadcast, broadcastToConversation: vi.fn() }));
import { deleteChatHistory, restoreChatHistory } from '../../server/services/chatDeletion.service';
import { chatController } from '../../server/controllers/chat.controller';

beforeEach(() => {
  vi.resetAllMocks();
  database.$transaction.mockImplementation(async callback => callback(tx));
  tx.$queryRaw.mockResolvedValue([{ id: 'conv' }]);
  tx.conversation.findUnique.mockResolvedValue({ id: 'conv', buyerId: 'buyer', sellerId: 'seller' });
  tx.chatMessage.findFirst.mockResolvedValue({ id: 'message' });
  tx.chatMessage.findMany.mockResolvedValue([{ id: 'message' }]);
  tx.chatMessage.updateMany.mockResolvedValue({ count: 1 });
});

describe('Authorized, committed chat deletions', () => {
  it('rejects outsiders without changing any message or conversation', async () => {
    await expect(deleteChatHistory('outsider', 'conv', 'message')).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.chatMessage.updateMany).not.toHaveBeenCalled();
    expect(tx.conversation.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a message belonging to another conversation', async () => {
    tx.chatMessage.findFirst.mockResolvedValue(null);
    await expect(deleteChatHistory('buyer', 'conv', 'foreign-message')).rejects.toMatchObject({ statusCode: 404 });
    expect(tx.chatMessage.updateMany).not.toHaveBeenCalled();
  });

  it('does not add duplicate deletion markers for repeated deletes', async () => {
    tx.chatMessage.findMany.mockResolvedValue([]);
    const change = await deleteChatHistory('buyer', 'conv', 'message');
    expect(change.messageIds).toEqual([]);
    expect(tx.chatMessage.updateMany).not.toHaveBeenCalled();
  });

  it('awaits the database commit before broadcasting success to the deleting user', async () => {
    let commit!: (result: unknown) => void;
    database.$transaction.mockImplementation(callback => new Promise(resolve => {
      void callback(tx).then(result => { commit = () => resolve(result); });
    }));
    const req = { params: { id: 'conv', messageId: 'message' }, user: { id: 'buyer' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    const pending = chatController.deleteMessage(req as never, res as never, next);
    await vi.waitFor(() => expect(commit).toBeTypeOf('function'));
    expect(broadcast).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    commit(undefined);
    await pending;
    expect(next).not.toHaveBeenCalled();
    expect(broadcast).toHaveBeenCalledOnce();
    expect(broadcast).toHaveBeenCalledWith('buyer', 'chat-history-changed', expect.objectContaining({ userId: 'buyer', messageIds: ['message'] }));
  });

  it('does not report success or broadcast when the database rejects deletion', async () => {
    tx.chatMessage.updateMany.mockRejectedValue(new Error('Database unavailable'));
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await chatController.clearMessages({ params: { id: 'conv' }, user: { id: 'buyer' } } as never, res as never, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Database unavailable' }));
    expect(broadcast).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it('restores only message IDs belonging to the authorized conversation', async () => {
    tx.chatMessage.findMany.mockResolvedValue([{ id: 'own-message' }]);
    const change = await restoreChatHistory('buyer', 'conv', ['own-message', 'foreign-message']);
    expect(change.messageIds).toEqual(['own-message']);
    expect(tx.$executeRaw.mock.calls[0]).toContainEqual(['own-message']);
  });
});
