import { isApiConfigured } from '../../config/env.ts';
import type { CampusNotification, NotificationType } from '../../types/marketplace.ts';
import { apiRequest, getStoredAuthToken } from './client.ts';
import { API_ENDPOINTS } from './endpoints.ts';

const NOTIFICATIONS_STORAGE_KEY = 'tradex_campus_notifications';

const INITIAL_NOTIFICATIONS: CampusNotification[] = [];

type NotificationListener = (notifications: CampusNotification[]) => void;
const listeners = new Set<NotificationListener>();

function loadStoredNotifications(): CampusNotification[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (err) {
    console.error('[NotificationService] Failed to load notifications from storage:', err);
  }
  return [...INITIAL_NOTIFICATIONS];
}

function saveStoredNotifications(notifs: CampusNotification[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifs));
    }
  } catch (err) {
    console.error('[NotificationService] Failed to persist notifications:', err);
  }
}

let activeNotifications: CampusNotification[] = loadStoredNotifications();

function notifyListeners(): void {
  const current = [...activeNotifications];
  listeners.forEach((listener) => {
    try {
      listener(current);
    } catch (e) {
      console.error('[NotificationService] Listener error:', e);
    }
  });
}

export const notificationService = {
  subscribe(listener: NotificationListener): () => void {
    listeners.add(listener);
    listener([...activeNotifications]);
    return () => listeners.delete(listener);
  },

  clearNotifications(): void {
    activeNotifications = [];
    saveStoredNotifications(activeNotifications);
    notifyListeners();
  },

  async fetchNotifications(): Promise<CampusNotification[]> {
    if (!isApiConfigured()) {
      return [...activeNotifications];
    }
    if (!getStoredAuthToken()) {
      activeNotifications = [];
      saveStoredNotifications(activeNotifications);
      notifyListeners();
      return [];
    }
    try {
      const res = await apiRequest<unknown>(API_ENDPOINTS.notifications.list);
      const rawList = Array.isArray(res)
        ? res
        : res && typeof res === 'object' && 'notifications' in res && Array.isArray((res as { notifications: unknown }).notifications)
          ? (res as { notifications: unknown[] }).notifications
          : [];
      const serverNotifs: CampusNotification[] = rawList.map((raw) => {
        const item = raw as CampusNotification & { createdAt?: string };
        return {
          ...item,
          timestamp:
            item.timestamp ||
            (item.createdAt
              ? new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : 'Just now'),
        };
      });
      activeNotifications = serverNotifs;
      saveStoredNotifications(activeNotifications);
      notifyListeners();
      return serverNotifs;
    } catch {
      return [...activeNotifications];
    }
  },

  getUnreadCount(): number {
    return activeNotifications.filter((n) => !n.read).length;
  },

  getNotifications(): CampusNotification[] {
    return [...activeNotifications];
  },

  async markAsRead(notificationId: string): Promise<void> {
    const item = activeNotifications.find((n) => n.id === notificationId);
    if (!item || item.read) return;

    item.read = true;
    saveStoredNotifications(activeNotifications);
    notifyListeners();

    if (isApiConfigured()) {
      await apiRequest<void>(API_ENDPOINTS.notifications.markRead(notificationId), {
        method: 'PATCH',
      }).catch((e) => console.warn('[NotificationService] Server markRead failed:', e));
    }
  },

  async markAllAsRead(): Promise<void> {
    let changed = false;
    activeNotifications.forEach((n) => {
      if (!n.read) {
        n.read = true;
        changed = true;
      }
    });

    if (changed) {
      saveStoredNotifications(activeNotifications);
      notifyListeners();
    }

    if (isApiConfigured()) {
      await apiRequest<void>(API_ENDPOINTS.notifications.markAllRead, {
        method: 'POST',
      }).catch((e) => console.warn('[NotificationService] Server markAllRead failed:', e));
    }
  },

  async pushNotification(payload: {
    type: NotificationType;
    title: string;
    message: string;
    userId?: string;
    data?: CampusNotification['data'];
  }): Promise<CampusNotification> {
    const newNotif: CampusNotification = {
      id: 'notif-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      userId: payload.userId || 'u-demo-1',
      type: payload.type,
      title: payload.title,
      message: payload.message,
      timestamp: 'Just now',
      read: false,
      data: payload.data,
    };

    activeNotifications.unshift(newNotif);
    // Keep max 30 notifications in history
    if (activeNotifications.length > 30) {
      activeNotifications = activeNotifications.slice(0, 30);
    }
    saveStoredNotifications(activeNotifications);
    notifyListeners();
    return newNotif;
  },
};
