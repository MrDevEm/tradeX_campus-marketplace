// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import type { ChatMessage, Conversation } from '../../src/types/marketplace';
import type { ChatHistoryChange } from '../../src/services/api/messaging.service';

vi.mock('../../src/config/env.ts', () => ({ isApiConfigured: vi.fn(() => true), ENV: { apiBaseUrl: 'http://localhost:3001/api', requestTimeoutMs: 60000 } }));
import { isApiConfigured } from '../../src/config/env';
import { initMessaging } from '../../src/features/messaging';
import { messagingService } from '../../src/services/api/messaging.service';
import { chatService } from '../../src/services/api/chat.service';
import { authService } from '../../src/services/api/auth.service';

const first: ChatMessage = { id: 'message-first', in: true, time: '10:00', text: 'First message' };
const second: ChatMessage = { id: 'message-second', in: false, time: '10:01', text: 'Second message' };
let remoteMessages: ChatMessage[];
let historyListener: (change: ChatHistoryChange) => void;
let messageListener: (message: ChatMessage, conversationId: string) => void;
let connectionListener: (status: 'connected' | 'connecting' | 'disconnected') => void;

beforeEach(async () => {
  vi.mocked(isApiConfigured).mockReturnValue(true);
  localStorage.clear();
  localStorage.setItem('tradex_auth_token', 'test-token');
  const doc = new DOMParser().parseFromString(fs.readFileSync('index.html', 'utf8'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ id: 'buyer', fullName: 'Buyer', email: 'buyer@mu.edu.et', verified: true, role: 'STUDENT', status: 'APPROVED' });
  remoteMessages = structuredClone([first, second]);
  const conversation = (): Conversation => ({ id: 'conv-1', seller: 'Seller', item: 'Textbook', img: '', priceLabel: '100 ETB', pinned: false, lastTime: '10:01', sharedMedia: [], messages: structuredClone(remoteMessages) });
  vi.spyOn(messagingService, 'fetchConversations').mockImplementation(async () => [conversation()]);
  vi.spyOn(messagingService, 'fetchMessages').mockImplementation(async () => structuredClone(remoteMessages));
  vi.spyOn(chatService, 'subscribeConversation').mockImplementation(() => {});
  vi.spyOn(chatService, 'onHistoryChange').mockImplementation(listener => { historyListener = listener; return () => {}; });
  vi.spyOn(chatService, 'onMessage').mockImplementation(listener => { messageListener = listener; return () => {}; });
  vi.spyOn(chatService, 'onConnectionChange').mockImplementation(listener => { connectionListener = listener; return () => {}; });
  const messaging = initMessaging({ getListings: () => [], getSelectedListing: () => undefined, openItemDetails: vi.fn() });
  messaging.openInboxModal();
  await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).not.toBeNull());
});
afterEach(() => vi.restoreAllMocks());

function deleteSecond() {
  document.querySelector<HTMLButtonElement>('[data-del-mid="message-second"]')!.click();
}
function clearHistory() {
  document.getElementById('chat-menu-clear')!.click();
}
function result(messageIds = [second.id]): ChatHistoryChange {
  return { conversationId: 'conv-1', messageIds, conversationDeleted: false };
}

describe('Database-confirmed chat history changes', () => {
  it('keeps messages visible and reports failed deletion instead of silently hiding them', async () => {
    vi.spyOn(messagingService, 'deleteMessage').mockRejectedValue(new Error('Could not delete this message. Try again.'));
    deleteSecond();
    await vi.waitFor(() => expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Could not save'));
    expect(document.querySelector('[data-mid="message-second"]')).not.toBeNull();
    expect(document.querySelector('.tradex-toast-action')).toBeNull();
  });

  it('waits for persistence and prevents duplicate requests while deletion is pending', async () => {
    let finish!: (change: ChatHistoryChange) => void;
    const deletion = vi.spyOn(messagingService, 'deleteMessage').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    deleteSecond();
    deleteSecond();
    expect(deletion).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-mid="message-second"]')).not.toBeNull();
    remoteMessages = [structuredClone(first)];
    finish(result());
    await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).toBeNull());
    expect(document.getElementById('conv-list')!.textContent).not.toContain('Second message');
  });

  it('does not clear history on API failure', async () => {
    vi.spyOn(messagingService, 'clearConversation').mockRejectedValue(new Error('Could not clear history. Try again.'));
    clearHistory();
    await vi.waitFor(() => expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Could not save'));
    expect(document.querySelectorAll('.chat-msg-group[data-mid]')).toHaveLength(2);
  });

  it('persists Undo through the restore API before reloading messages', async () => {
    vi.spyOn(messagingService, 'deleteMessage').mockImplementation(async () => { remoteMessages = [structuredClone(first)]; return result(); });
    const restore = vi.spyOn(messagingService, 'restoreHistory').mockImplementation(async change => { remoteMessages = structuredClone([first, second]); return { ...change, restored: true }; });
    deleteSecond();
    await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).toBeNull());
    document.querySelector<HTMLButtonElement>('.tradex-toast-action')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).not.toBeNull());
    expect(restore).toHaveBeenCalledWith(result());
  });

  it('keeps a cleared history empty in a fresh chat instance and restores it only through saved Undo', async () => {
    const clearedIds = remoteMessages.map(message => message.id);
    vi.spyOn(messagingService, 'clearConversation').mockImplementation(async () => { remoteMessages = []; return result(clearedIds); });
    const restore = vi.spyOn(messagingService, 'restoreHistory').mockImplementation(async change => {
      remoteMessages = structuredClone([first, second]);
      return { ...change, restored: true };
    });
    clearHistory();
    await vi.waitFor(() => expect(document.querySelectorAll('.chat-msg-group[data-mid]')).toHaveLength(0));
    const freshChat = initMessaging({ getListings: () => [], getSelectedListing: () => undefined, openItemDetails: vi.fn() });
    freshChat.openInboxModal();
    await vi.waitFor(() => expect(vi.mocked(messagingService.fetchConversations).mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(document.querySelectorAll('.chat-msg-group[data-mid]')).toHaveLength(0);
    document.querySelector<HTMLButtonElement>('.tradex-toast-action')!.click();
    await vi.waitFor(() => expect(restore).toHaveBeenCalledWith(result(clearedIds)));
    expect(remoteMessages.map(message => message.id)).toEqual(clearedIds);
  });

  it('does not restore a message locally when Undo cannot be saved', async () => {
    vi.spyOn(messagingService, 'deleteMessage').mockImplementation(async () => { remoteMessages = [structuredClone(first)]; return result(); });
    vi.spyOn(messagingService, 'restoreHistory').mockRejectedValue(new Error('Could not restore history. Try again.'));
    deleteSecond();
    await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).toBeNull());
    document.querySelector<HTMLButtonElement>('.tradex-toast-action')!.click();
    await vi.waitFor(() => expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Could not restore'));
    expect(document.querySelector('[data-mid="message-second"]')).toBeNull();
  });

  it('applies a deletion from another device and ignores an old message event', async () => {
    historyListener(result());
    expect(document.querySelector('[data-mid="message-second"]')).toBeNull();
    messageListener(structuredClone(second), 'conv-1');
    expect(document.querySelector('[data-mid="message-second"]')).toBeNull();
  });

  it('does not let a stale fetch restore messages after deletion', async () => {
    let staleResponse!: (messages: ChatMessage[]) => void;
    vi.mocked(messagingService.fetchMessages).mockReturnValueOnce(new Promise(resolve => { staleResponse = resolve; }));
    document.querySelector<HTMLButtonElement>('.conv-item')!.click();
    historyListener(result());
    staleResponse(structuredClone([first, second]));
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector('[data-mid="message-second"]')).toBeNull();
  });

  it('resynchronizes deletions missed while a device was disconnected', async () => {
    connectionListener('disconnected');
    remoteMessages = [structuredClone(first)];
    connectionListener('connected');
    await vi.waitFor(() => expect(document.querySelector('[data-mid="message-second"]')).toBeNull());
  });

  it('does not pretend deletion was persisted when no backend is configured', async () => {
    vi.mocked(isApiConfigured).mockReturnValue(false);
    const deletion = vi.spyOn(messagingService, 'deleteMessage');
    deleteSecond();
    expect(deletion).not.toHaveBeenCalled();
    expect(document.querySelector('[data-mid="message-second"]')).not.toBeNull();
    expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Connect to TradeX');
  });
});
