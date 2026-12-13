import { authService } from '../services/api/auth.service';
import { listingsService } from '../services/api/listings.service';
import { chatService } from '../services/api/chat.service';
import { isApiConfigured } from '../config/env';
import type { Listing } from '../types/marketplace';

let owner: string | undefined;
let items: Listing[] = [];
let loaded = false;
let version = 0;
let generation = 0;
let started = false;
const pending = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
function currentOwner() {
  const user = authService.getCurrentUser();
  return user && authService.isAuthenticated() ? user.id : undefined;
}
function ensureOwner() {
  const next = currentOwner();
  if (next === owner) return;
  owner = next; items = []; loaded = false; pending.clear(); version++; generation++; notify();
}

export const savedListings = {
  get items() { ensureOwner(); return items; },
  get loaded() { ensureOwner(); return loaded; },
  has(id: string) { ensureOwner(); return items.some(item => item.id === id); },
  isPending(id: string) { ensureOwner(); return pending.has(id); },
  subscribe(listener: () => void) {
    listeners.add(listener);
    if (!started) {
      started = true;
      authService.subscribe(() => { ensureOwner(); void savedListings.refresh(); });
      chatService.onSavedItemsChange(() => { void savedListings.refresh(); });
      chatService.onConnectionChange(status => { if (status === 'connected') void savedListings.refresh(); });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void savedListings.refresh(); });
    }
    ensureOwner();
    return () => listeners.delete(listener);
  },
  async refresh() {
    ensureOwner();
    if (!owner || !isApiConfigured() || pending.size) return;
    const account = owner, session = generation, request = ++version;
    try {
      const remote = await listingsService.fetchSavedListings();
      if (account !== currentOwner() || session !== generation || request !== version || pending.size || !remote) return;
      items = remote.map(item => ({ ...item, saved: true })); loaded = true; notify();
    } catch { /* Retain the last confirmed state; a failed fetch must not erase bookmarks. */ }
  },
  async set(item: Listing, saved: boolean) {
    ensureOwner();
    if (!owner || !isApiConfigured()) throw new Error('Please sign in and connect to TradeX to save items.');
    if (pending.has(item.id)) return;
    const account = owner, session = generation;
    // A partial marketplace page cannot tell us how many bookmarks exist.
    // Resolve the full list before allowing an optimistic mutation of its count.
    if (!loaded) {
      await savedListings.refresh();
      if (currentOwner() !== account || session !== generation) return;
      if (!loaded) throw new Error('Could not load your saved items. Please try again.');
    }
    const previous = items.find(entry => entry.id === item.id);
    const wasSaved = previous ? true : loaded ? false : item.saved;
    pending.add(item.id); version++;
    items = saved ? [{ ...item, saved: true }, ...items.filter(entry => entry.id !== item.id)] : items.filter(entry => entry.id !== item.id);
    loaded = true; notify();
    try {
      const result = await listingsService.toggleSaveListing(item.id, saved);
      if (!result || result.saved !== saved) throw new Error('Could not confirm the saved-item change. Please try again.');
    } catch (error) {
      if (currentOwner() === account && session === generation) {
        items = items.filter(entry => entry.id !== item.id);
        if (wasSaved) items.push({ ...(previous || item), saved: true });
      }
      throw error;
    } finally {
      if (currentOwner() === account && session === generation) {
        pending.delete(item.id); version++; notify();
        if (!pending.size) void savedListings.refresh();
      }
    }
  },
};
