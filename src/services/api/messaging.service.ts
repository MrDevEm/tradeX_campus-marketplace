import { isApiConfigured } from '../../config/env.ts';
import type { CampusMeetupSpot, ChatMessage, Conversation } from '../../types/marketplace.ts';
import { getStoredAuthUser, apiRequest } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

export interface ChatHistoryChange {
  conversationId: string;
  messageIds: string[];
  conversationDeleted: boolean;
  restored?: boolean;
  userId?: string;
}

interface BackendConversation {
  unreadCount?: number;
  id: string;
  listingId?: string;
  listing?: {
    sellerId?: string;
    publicSellerName?: string | null;
    id?: string;
    title?: string;
    price?: number | string;
    type?: string;
    images?: string[];
  };
  seller?: string | {
    id?: string;
    fullName?: string;
    studentProfile?: { telegramUsername?: string | null } | null;
  };
  participant?: {
    id?: string;
    fullName?: string;
    department?: string;
    telegramUsername?: string | null;
  };
  item?: string;
  priceLabel?: string;
  img?: string;
  pinned?: boolean;
  lastTime?: string;
  lastMessageAt?: string;
  lastMessage?: {
    id: string;
    senderId?: string;
    text: string;
    createdAt?: string;
    isMeetupProposal?: boolean;
  } | null;
  messages?: ChatMessage[];
  sharedMedia?: string[];
}

interface BackendChatMessage {
  id: string;
  senderId?: string;
  in?: boolean;
  text: string;
  read?: boolean;
  edited?: boolean;
  editedAt?: string | null;
  time?: string;
  createdAt?: string;
  img?: string;
  mediaUrl?: string | null;
  isMeetupProposal?: boolean;
  meetupSpot?: CampusMeetupSpot | null;
  meetupDetails?: CampusMeetupSpot;
}

function formatMessageTime(isoOrTime?: string): string {
  if (!isoOrTime) {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  if (/^\d{1,2}:\d{2}/.test(isoOrTime)) return isoOrTime;
  const d = new Date(isoOrTime);
  if (isNaN(d.getTime())) return isoOrTime;
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

export function normalizeBackendMessage(raw: BackendChatMessage): ChatMessage {
  const currentUserId = getStoredAuthUser()?.id;
  const isIncoming =
    typeof raw.in === 'boolean'
      ? raw.in
      : Boolean(currentUserId && raw.senderId && raw.senderId !== currentUserId);

  return {
    id: raw.id,
    in: isIncoming,
    time: raw.time || formatMessageTime(raw.createdAt),
    text: raw.text,
    read: Boolean(raw.read),
    edited: Boolean(raw.edited),
    ...(raw.img || raw.mediaUrl ? { img: raw.img || raw.mediaUrl || undefined } : {}),
    ...(raw.isMeetupProposal ? { isMeetupProposal: true } : {}),
    ...(raw.meetupDetails || raw.meetupSpot
      ? { meetupDetails: raw.meetupDetails || raw.meetupSpot || undefined }
      : {}),
  };
}

export function normalizeBackendConversation(raw: BackendConversation): Conversation {
  const sellerName =
    typeof raw.seller === 'string'
      ? raw.seller
      : raw.participant?.fullName || raw.seller?.fullName || 'Campus Student';
  const title = raw.item || raw.listing?.title || 'Campus Listing';
  const rawPrice = Number(raw.listing?.price ?? 0);
  const priceLabel =
    raw.priceLabel || (raw.listing?.type?.toUpperCase() === 'SWAP' ? 'Swap' : raw.listing?.type?.toUpperCase() === 'GIVEAWAY' ? 'Free' : `${rawPrice.toLocaleString()} ETB`);
  const img = raw.img || raw.listing?.images?.[0] || '/images/products/laptop.jpg';
  const lastTime = raw.lastTime || formatMessageTime(raw.lastMessage?.createdAt || raw.lastMessageAt);

  const initialMessages: ChatMessage[] = Array.isArray(raw.messages)
    ? raw.messages.map((m) => normalizeBackendMessage(m as unknown as BackendChatMessage))
    : raw.lastMessage
      ? [normalizeBackendMessage(raw.lastMessage)]
      : [];

  return {
    id: raw.id,
    listingId: raw.listingId || raw.listing?.id,
    seller: sellerName,
    unreadCount: Math.max(0, Number(raw.unreadCount) || 0),
    ...(raw.listing?.publicSellerName && raw.listing.sellerId !== getStoredAuthUser()?.id
      ? { publicSellerName: raw.listing.publicSellerName } : {}),
    ...((raw.participant?.telegramUsername ||
      (typeof raw.seller === 'object' ? raw.seller.studentProfile?.telegramUsername : null))
      ? {
          sellerTelegram:
            raw.participant?.telegramUsername ||
            (typeof raw.seller === 'object' ? raw.seller.studentProfile?.telegramUsername || undefined : undefined),
        }
      : {}),
    item: title,
    priceLabel,
    img,
    pinned: Boolean(raw.pinned),
    lastTime,
    sharedMedia: Array.isArray(raw.sharedMedia) ? raw.sharedMedia : [],
    messages: initialMessages,
  };
}

export const messagingService = {
  async fetchConversations(): Promise<Conversation[] | null> {
    if (!isApiConfigured()) return null;
    const raw = await apiRequest<BackendConversation[]>(API_ENDPOINTS.messaging.conversations);
    return (raw || []).map(normalizeBackendConversation);
  },

  async createOrGetConversation(listingId: string): Promise<Conversation | null> {
    if (!isApiConfigured()) return null;
    const raw = await apiRequest<BackendConversation>(API_ENDPOINTS.messaging.conversations, {
      method: 'POST',
      body: { listingId },
    });
    return raw ? normalizeBackendConversation(raw) : null;
  },

  async markRead(conversationId: string): Promise<void> {
    if (!isApiConfigured()) return;
    await apiRequest(`/conversations/${encodeURIComponent(conversationId)}/read`, { method: 'POST' });
  },

  async fetchMessages(conversationId: string): Promise<ChatMessage[] | null> {
    if (!isApiConfigured()) return null;
    const raw = await apiRequest<BackendChatMessage[]>(API_ENDPOINTS.messaging.messages(conversationId));
    return (raw || []).map(normalizeBackendMessage);
  },

  async sendMessage(
    conversationId: string,
    payload: { text: string; img?: string; isMeetupProposal?: boolean; meetupSpotId?: string }
  ): Promise<ChatMessage | null> {
    if (!isApiConfigured()) return null;
    const raw = await apiRequest<BackendChatMessage>(API_ENDPOINTS.messaging.messages(conversationId), {
      method: 'POST',
      body: payload,
    });
    return raw ? normalizeBackendMessage(raw) : null;
  },

  async deleteMessage(conversationId: string, messageId: string): Promise<ChatHistoryChange | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<ChatHistoryChange>(API_ENDPOINTS.messaging.deleteMessage(conversationId, messageId), {
      method: 'DELETE',
    });
  },

  async editMessage(conversationId: string, messageId: string, text: string): Promise<ChatMessage | null> {
    if (!isApiConfigured()) return null;
    const raw = await apiRequest<BackendChatMessage>(API_ENDPOINTS.messaging.editMessage(conversationId, messageId), {
      method: 'PATCH',
      body: { text },
    });
    return raw ? normalizeBackendMessage(raw) : null;
  },

  async clearConversation(conversationId: string): Promise<ChatHistoryChange | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<ChatHistoryChange>(API_ENDPOINTS.messaging.messages(conversationId), {
      method: 'DELETE',
    });
  },

  async deleteConversation(conversationId: string): Promise<ChatHistoryChange | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<ChatHistoryChange>(API_ENDPOINTS.messaging.conversationDetail(conversationId), {
      method: 'DELETE',
    });
  },

  async restoreHistory(change: ChatHistoryChange): Promise<ChatHistoryChange | null> {
    if (!isApiConfigured()) return null;
    return apiRequest<ChatHistoryChange>(change.conversationDeleted
      ? API_ENDPOINTS.messaging.restoreConversation(change.conversationId)
      : API_ENDPOINTS.messaging.restoreMessages(change.conversationId), {
      method: 'POST',
      body: { messageIds: change.messageIds },
    });
  },

  async togglePinConversation(conversationId: string, pinned: boolean): Promise<void> {
    if (!isApiConfigured()) return;
    await apiRequest<void>(API_ENDPOINTS.messaging.pinConversation(conversationId), {
      method: 'PATCH',
      body: { pinned },
    });
  },

  async reportConversation(conversationId: string, reason = 'campus-safety-report'): Promise<{ id: string; duplicate: boolean }> {
    if (!isApiConfigured()) throw new Error('Connect to TradeX to submit a report.');
    return apiRequest<{ id: string; duplicate: boolean }>(API_ENDPOINTS.messaging.reportConversation(conversationId), {
      method: 'POST',
      body: { reason },
    });
  },
};
