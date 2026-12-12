import type { ChatHistoryChange } from './messaging.service';
import { ENV, isApiConfigured } from '../../config/env.ts';
import type { CampusMeetupSpot, ChatMessage, Conversation, Listing } from '../../types/marketplace.ts';
import { apiRequest, getStoredAuthToken } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';
import { authService } from './auth.service.ts';
import { notificationService } from './notification.service.ts';
import { playNotificationSound } from '../../utils/sound.ts';

export const CAMPUS_MEETUP_SPOTS: CampusMeetupSpot[] = [
  {
    id: 'spot-lib',
    name: 'Main Library Plaza (North Entrance)',
    description: 'Well-lit central campus area with security presence and CCTV coverage.',
    safetyRating: 'Verified Safe Zone • High Foot Traffic',
    landmark: 'Opposite Academic Quadrangle',
  },
  {
    id: 'spot-union',
    name: 'Student Union Lounge (Ground Floor)',
    description: 'Open indoor student area with daylight hours and campus Wi-Fi.',
    safetyRating: 'Verified Safe Zone • Daytime Access',
    landmark: 'Ground Floor Atrium',
  },
  {
    id: 'spot-gate1',
    name: 'Campus Gate 1 Security Checkpoint',
    description: 'University security staff present 24/7; safest exchange spot for high-value items.',
    safetyRating: 'Highest Security • 24/7 Monitored',
    landmark: 'Main Campus Guard Pavilion',
  },
  {
    id: 'spot-cafe',
    name: 'Central Campus Cafeteria Entrance',
    description: 'Active student gathering point during lunchtime and late afternoon.',
    safetyRating: 'Verified Safe Zone • Peak Hours',
    landmark: 'Near Student Services Building',
  },
];

export type MarketplaceRealtimeEvent =
  | { type: 'listing-created'; listing: Listing }
  | { type: 'listing-updated'; listing: Listing }
  | { type: 'listing-deleted'; id: string }
  | {
      type: 'banner-updated';
      banner: { badgeTag?: string; badgeText?: string; headline1?: string; headline2?: string; subline?: string };
    };

type MessageListener = (message: ChatMessage, conversationId: string) => void;
type TypingListener = (data: { conversationId: string; sender: string; isTyping: boolean }) => void;
type ConnectionListener = (status: 'connected' | 'connecting' | 'disconnected') => void;
type ConversationReadListener = (data: { conversationId: string; messageIds?: string[] }) => void;
type MarketplaceEventListener = (event: MarketplaceRealtimeEvent) => void;

const reportListeners = new Set<() => void>();
const historyListeners = new Set<(change: ChatHistoryChange) => void>();
const messageListeners = new Set<MessageListener>();
const savedListeners = new Set<() => void>();
const readListeners = new Set<ConversationReadListener>();
const typingListeners = new Set<TypingListener>();
const connectionListeners = new Set<ConnectionListener>();
const marketplaceEventListeners = new Set<MarketplaceEventListener>();

let connectionStatus: 'connected' | 'connecting' | 'disconnected' = 'connected';
let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
const subscribedConversations = new Set<string>();

function notifyConnectionChange(status: 'connected' | 'connecting' | 'disconnected'): void {
  connectionStatus = status;
  connectionListeners.forEach((l) => l(status));
}

function getFormattedTime(): string {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function getWsUrl(): string {
  if (isApiConfigured()) {
    const base = (typeof window !== 'undefined' && (window as unknown as { __API_BASE__?: string }).__API_BASE__) || ENV.apiBaseUrl || 'http://localhost:3001/api';
    return base.replace(/^http/, 'ws').replace(/\/api$/, '') + '/ws';
  }
  if (typeof window !== 'undefined' && window.location) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://localhost:3001/ws';
}

export const chatService = {
  getConnectionStatus(): 'connected' | 'connecting' | 'disconnected' {
    return connectionStatus;
  },

  connectWebSocket(token?: string): void {
    if (typeof WebSocket === 'undefined') return;
    if (socket && socket.readyState === WebSocket.OPEN) {
      if (token) {
        socket.send(JSON.stringify({ type: 'auth', token }));
        subscribedConversations.forEach((convId) => {
          socket?.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${convId}` }));
        });
      }
      return;
    }
    if (socket && socket.readyState === WebSocket.CONNECTING) {
      return;
    }

    notifyConnectionChange('connecting');
    const resolvedToken = token || getStoredAuthToken() || undefined;
    const wsUrl = getWsUrl() + (resolvedToken ? `?token=${encodeURIComponent(resolvedToken)}` : '');

    try {
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        notifyConnectionChange('connected');
        const authToken = getStoredAuthToken() || token || undefined;
        if (authToken) {
          socket?.send(JSON.stringify({ type: 'auth', token: authToken }));
        }
        subscribedConversations.forEach((convId) => {
          socket?.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${convId}` }));
        });
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const { event: eventName, data } = payload;

          if (eventName === 'report-changed' || eventName === 'authenticated') {
            reportListeners.forEach(listener => listener());
          } else if (eventName === 'chat-history-changed' && data && data.userId === authService.getCurrentUser()?.id) {
            historyListeners.forEach(listener => listener(data as ChatHistoryChange));
          } else if (eventName === 'saved-items-changed') {
            savedListeners.forEach(listener => listener());
          } else if (eventName === 'conversation-read') {
            readListeners.forEach(listener => listener({ conversationId: data?.conversationId, messageIds: data?.messageIds }));
          } else if (eventName === 'message-edited' && data) {
            const currentUserId = authService.getCurrentUser()?.id;
            const edited: ChatMessage = {
              id: data.id,
              in: Boolean(!currentUserId || !data.senderId || data.senderId !== currentUserId),
              time: getFormattedTime(),
              text: data.text || '',
              read: Boolean(data.read),
              edited: true,
              ...(data.img || data.mediaUrl ? { img: data.img || data.mediaUrl } : {}),
              isMeetupProposal: Boolean(data.isMeetupProposal),
              meetupDetails: data.meetupSpot || undefined,
            };
            messageListeners.forEach((listener) => listener(edited, data.conversationId));
          } else if (eventName === 'new-message' && data) {
            const currentUserId = authService.getCurrentUser()?.id;
            const incoming: ChatMessage = {
              id: data.id || 'msg-' + Date.now(),
              in: Boolean(!currentUserId || !data.senderId || data.senderId !== currentUserId),
              time: getFormattedTime(),
              text: data.text || '',
              ...(data.img || data.mediaUrl ? { img: data.img || data.mediaUrl } : {}),
              isMeetupProposal: Boolean(data.isMeetupProposal),
              meetupDetails: data.meetupSpot || undefined,
            };
            messageListeners.forEach((l) => l(incoming, data.conversationId));
          } else if (eventName === 'typing' && data) {
            typingListeners.forEach((l) =>
              l({
                conversationId: data.conversationId,
                sender: data.sender || 'Student',
                isTyping: Boolean(data.isTyping),
              })
            );
          } else if (eventName === 'new-notification' && data) {
            const soundCategory = data.type === 'CHAT'
              ? 'messages'
              : data.type === 'LISTING_OFFER'
                ? 'listings'
                : 'account';
            playNotificationSound(soundCategory);
            void notificationService.pushNotification({
              id: data.id ? String(data.id) : undefined,
              type: data.type || 'CHAT',
              title: data.title || 'Campus Alert',
              message: data.message || '',
              data: { entityId: data.entityId },
            });
          } else if (eventName === 'verification-updated' && data) {
            const currentUser = authService.getCurrentUser();
            if (currentUser) {
              const updatedStatus = data.status || 'APPROVED';
              authService.setCurrentUser({
                ...currentUser,
                status: updatedStatus,
                verified: updatedStatus === 'APPROVED',
                rejectionReason: data.rejectionReason ?? null,
              });
            }
          } else if (eventName === 'listing-created' && data) {
            marketplaceEventListeners.forEach((l) => l({ type: 'listing-created', listing: data as Listing }));
          } else if (eventName === 'listing-updated' && data) {
            marketplaceEventListeners.forEach((l) => l({ type: 'listing-updated', listing: data as Listing }));
          } else if (eventName === 'listing-deleted' && data?.id) {
            marketplaceEventListeners.forEach((l) => l({ type: 'listing-deleted', id: String(data.id) }));
          } else if (eventName === 'banner-updated' && data) {
            marketplaceEventListeners.forEach((l) => l({ type: 'banner-updated', banner: data }));
          }
        } catch (e) {
          console.warn('[ChatService] Failed to parse WebSocket message:', e);
        }
      };

      socket.onclose = () => {
        notifyConnectionChange('disconnected');
        socket = null;
        if (isApiConfigured() && !reconnectTimer && typeof window !== 'undefined') {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            this.connectWebSocket(getStoredAuthToken() || undefined);
          }, 3000);
        }
      };

      socket.onerror = () => {
        notifyConnectionChange('disconnected');
      };
    } catch {
      notifyConnectionChange('disconnected');
    }
  },

  sendTyping(conversationId: string, isTyping: boolean): void {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'typing', conversationId, isTyping }));
    }
  },

  subscribeConversation(conversationId: string): void {
    if (!conversationId) return;
    subscribedConversations.add(conversationId);
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'subscribe', channel: `private-chat-${conversationId}` }));
    }
  },

  onMessage(listener: MessageListener): () => void {
    messageListeners.add(listener);
    return () => messageListeners.delete(listener);
  },

  onSavedItemsChange(listener: () => void): () => void {
    savedListeners.add(listener);
    return () => savedListeners.delete(listener);
  },

  onConversationRead(listener: ConversationReadListener): () => void {
    readListeners.add(listener);
    return () => readListeners.delete(listener);
  },

  onReportChange(listener: () => void): () => void {
    reportListeners.add(listener);
    return () => reportListeners.delete(listener);
  },

  onHistoryChange(listener: (change: ChatHistoryChange) => void): () => void {
    historyListeners.add(listener);
    return () => historyListeners.delete(listener);
  },

  onTyping(listener: TypingListener): () => void {
    typingListeners.add(listener);
    return () => typingListeners.delete(listener);
  },

  onConnectionChange(listener: ConnectionListener): () => void {
    connectionListeners.add(listener);
    listener(connectionStatus);
    return () => connectionListeners.delete(listener);
  },

  onMarketplaceEvent(listener: MarketplaceEventListener): () => void {
    marketplaceEventListeners.add(listener);
    return () => marketplaceEventListeners.delete(listener);
  },

  async sendMessage(
    conversationId: string,
    payload: {
      text: string;
      img?: string;
      meetupDetails?: CampusMeetupSpot;
      idempotencyKey?: string;
    }
  ): Promise<ChatMessage> {
    let sentMessage: ChatMessage = {
      id: 'msg-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      in: false, // Outgoing from current student
      time: getFormattedTime(),
      text: payload.text,
      img: payload.img,
      isMeetupProposal: Boolean(payload.meetupDetails),
      meetupDetails: payload.meetupDetails,
    };

    if (isApiConfigured()) {
      const persisted = await apiRequest<{
        id: string;
        text: string;
        createdAt?: string;
        isMeetupProposal?: boolean;
        meetupSpot?: CampusMeetupSpot | null;
      }>(API_ENDPOINTS.messaging.messages(conversationId), {
        method: 'POST',
        headers: payload.idempotencyKey
          ? { 'Idempotency-Key': payload.idempotencyKey }
          : undefined,
        body: {
          text: payload.text,
          ...(payload.img ? { img: payload.img } : {}),
          ...(payload.meetupDetails
            ? { isMeetupProposal: true, meetupSpotId: payload.meetupDetails.id }
            : {}),
          ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
        },
      });
      if (persisted?.id) {
        sentMessage = {
          ...sentMessage,
          id: persisted.id,
          isMeetupProposal: Boolean(persisted.isMeetupProposal ?? payload.meetupDetails),
          meetupDetails: persisted.meetupSpot || payload.meetupDetails,
        };
      }
    }

    // Broadcast outgoing message to active UI
    messageListeners.forEach((l) => l(sentMessage, conversationId));

    return sentMessage;
  },
};

// Keep private real-time subscriptions authenticated when the HTTP client rotates a session.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('tradex:token-refreshed', () => {
    if (socket?.readyState === WebSocket.OPEN) chatService.connectWebSocket(getStoredAuthToken() || undefined);
  });
}
