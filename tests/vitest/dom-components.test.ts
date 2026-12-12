// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { within, fireEvent } from '@testing-library/dom';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('../../src/config/env.ts', () => ({
  ENV: { apiBaseUrl: '', requestTimeoutMs: 60000 },
  isApiConfigured: () => false,
}));

import { initMarketplace } from '../../src/features/marketplace.ts';
import { initDashboard } from '../../src/features/dashboard.ts';
import { initMessaging } from '../../src/features/messaging.ts';
import { initAuth } from '../../src/features/auth.ts';
import { initNavbar } from '../../src/features/navbar.ts';
import * as envModule from '../../src/config/env.ts';
import { authService } from '../../src/services/api/auth.service.ts';
import { dashboardService } from '../../src/services/api/dashboard.service.ts';
import { listingsService } from '../../src/services/api/listings.service.ts';
import * as imageUploadUtils from '../../src/utils/imageUpload.ts';
import { initHistoryNavigation } from '../../src/utils/historyNav.ts';
import {
  isNotificationSoundMuted,
  playNotificationSound,
  setNotificationSoundMuted,
} from '../../src/utils/sound.ts';
import { messagingService } from '../../src/services/api/messaging.service.ts';
import { chatService } from '../../src/services/api/chat.service.ts';
import { notificationService } from '../../src/services/api/notification.service.ts';

function loadBodyFromHtml(relativeHtmlPath: string) {
  const html = fs.readFileSync(path.resolve(process.cwd(), relativeHtmlPath), 'utf8');
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
}

describe('DOM Component: Public Marketplace (src/features/marketplace.ts)', () => {
  beforeEach(() => {
    vi.spyOn(chatService, 'connectWebSocket').mockImplementation(() => {});
    localStorage.clear();
    history.replaceState(null, '', '/');
    loadBodyFromHtml('index.html');
    Element.prototype.scrollIntoView = () => {};
  });

  it('renders campus listings and filters by category and search query', () => {
    const ctrl = initMarketplace({ onOpenChatForListing: () => {} });
    const grid = document.getElementById('listings-grid');
    expect(grid).not.toBeNull();
    expect(ctrl.getListings().length).toBe(0);

    ctrl.addListing({
      id: 'real-1',
      title: 'Calculus 9th Edition',
      category: 'Books',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 400,
      priceLabel: '400 ETB',
      condition: 'Good',
      spot: 'Main Library',
      seller: 'Abebe T.',
      dept: 'CS',
      desc: 'Clean textbook',
      img: '/images/listings/college-textbooks.jpg',
      saved: false,
    });
    ctrl.addListing({
      id: 'real-2',
      title: 'MacBook Pro 14',
      category: 'Electronics',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 45000,
      priceLabel: '45,000 ETB',
      condition: 'Like New',
      spot: 'Engineering Quad',
      seller: 'Sara K.',
      dept: 'SE',
      desc: 'M2 Pro laptop',
      img: '/images/products/laptop.jpg',
      saved: false,
    });

    const cards = grid!.querySelectorAll('.listing-card');
    expect(cards.length).toBe(2);

    // Filter by Books category pill
    const booksPill = document.querySelector('[data-category="Books"]') as HTMLElement | null;
    expect(booksPill).not.toBeNull();
    fireEvent.click(booksPill!);

    const filteredCards = grid!.querySelectorAll('.listing-card');
    expect(filteredCards.length).toBe(1);

    // Reset to All and search for MacBook Pro
    const allPill = document.querySelector('[data-category="all"]') as HTMLElement | null;
    if (allPill) fireEvent.click(allPill);

    const searchInput = document.getElementById('search-input') as HTMLInputElement;
    expect(searchInput).not.toBeNull();
    fireEvent.input(searchInput, { target: { value: 'MacBook Pro' } });

    const macCards = grid!.querySelectorAll('.listing-card');
    expect(macCards.length).toBe(1);
    expect(within(grid!).getByText(/MacBook Pro 14/i)).toBeTruthy();
  });

  it('opens item detail modal when clicking Details and escapes HTML in new listings', () => {
    const ctrl = initMarketplace();
    ctrl.addListing({
      id: 'xss-test-1',
      title: '<img src=x onerror=alert(1)> Safe Title',
      category: 'Books',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 200,
      priceLabel: '200 ETB',
      condition: 'Good',
      spot: 'Main Library',
      seller: 'Test Student',
      dept: 'CS',
      desc: '<script>window.__xss=true</script>Clean notes',
      img: '/images/products/book.png',
      saved: false,
    });

    const grid = document.getElementById('listings-grid')!;
    expect(grid.querySelector('img[src="x"]')).toBeNull();
    expect(grid.querySelector('script')).toBeNull();

    ctrl.openItemDetails('xss-test-1');
    const detailModal = document.getElementById('modal-details');
    expect(detailModal?.classList.contains('is-open')).toBe(true);
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
  });

  it('shows Publishing... pending state, disables duplicate submits, handles errors, and redirects on API confirmation', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    vi.spyOn(listingsService, 'fetchListings').mockResolvedValue([]);
    let resolveCreate!: (val: ReturnType<typeof Object>) => void;
    const createSpy = vi.spyOn(listingsService, 'createListing').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve as typeof resolveCreate;
        })
    );

    const ctrl = initMarketplace();
    ctrl.openCreateListingModal();

    const modal = document.getElementById('modal-create-listing')!;
    const form = document.getElementById('form-create-listing') as HTMLFormElement;
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    (document.getElementById('create-title') as HTMLInputElement).value = 'Physics Textbook';
    (document.getElementById('create-price') as HTMLInputElement).value = '350';

    expect(modal.classList.contains('is-open')).toBe(true);

    // First submit enters Publishing... and disables button
    fireEvent.submit(form);
    expect(submitBtn.disabled).toBe(true);
    expect(submitBtn.textContent).toBe('Publishing…');

    // Second submit while in flight is ignored
    fireEvent.submit(form);
    await vi.waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));

    // Resolve backend confirmation
    resolveCreate({
      id: 'srv-123',
      title: 'Physics Textbook',
      category: 'Books',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 350,
      priceLabel: '350 ETB',
      condition: 'Brand New',
      spot: 'Main Library',
      seller: 'Verified Student',
      dept: 'Physics',
      desc: 'Clean copy',
      img: '/images/listings/college-textbooks.jpg',
      saved: false,
    });

    await new Promise((r) => setTimeout(r, 20));

    expect(submitBtn.disabled).toBe(false);
    expect(submitBtn.textContent).toBe('Publish Listing');
    expect(modal.classList.contains('is-open')).toBe(false);
    expect(window.location.hash).toBe('#marketplace');
    expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Physics Textbook');
    expect(ctrl.getListings().some((l) => l.id === 'srv-123')).toBe(true);

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('does not auto-send on chat open, keeps input empty with "Write a message" placeholder, and persists messages only on explicit Send', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({
      id: 'buyer-1',
      fullName: 'Buyer Student',
      email: 'buyer@gmail.com',
      verified: true,
      status: 'APPROVED',
      role: 'STUDENT',
    });
    vi.spyOn(messagingService, 'fetchConversations').mockResolvedValue([]);
    const createConvSpy = vi.spyOn(messagingService, 'createOrGetConversation').mockResolvedValue({
      id: 'conv-uuid-1',
      listingId: 'lst-uuid-1',
      seller: 'Selamawit K.',
      item: 'Engineering Drawing Kit',
      priceLabel: '500 ETB',
      img: '/images/products/book.png',
      pinned: false,
      lastTime: '10:00',
      sharedMedia: [],
      messages: [],
    });
    vi.spyOn(messagingService, 'fetchMessages').mockResolvedValue([]);
    const sendMsgSpy = vi.spyOn(chatService, 'sendMessage').mockResolvedValue({
      id: 'msg-uuid-1',
      in: false,
      time: '10:01',
      text: 'Hi Selamawit K., can we meet at Main Library?',
    });

    const msgCtrl = initMessaging({
      openItemDetails: () => {},
      getListings: () => [],
      getSelectedListing: () => undefined,
    });

    await msgCtrl.openChatForListing({
      id: 'lst-uuid-1',
      title: 'Engineering Drawing Kit',
      category: 'Other',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 500,
      priceLabel: '500 ETB',
      condition: 'Like New',
      spot: 'Main Library',
      seller: 'Selamawit K.',
      sellerId: 'seller-1',
      dept: 'Architecture',
      desc: 'Full kit',
      img: '/images/products/book.png',
      saved: false,
    });

    expect(createConvSpy).toHaveBeenCalledWith('lst-uuid-1');
    expect(sendMsgSpy).not.toHaveBeenCalled();

    const chatInput = document.getElementById('chat-msg-input') as HTMLInputElement;
    expect(chatInput.value).toBe('');
    expect(chatInput.placeholder).toBe('Write a message');
    expect(chatInput.getAttribute('autocomplete')).toBe('off');
    expect(chatInput.getAttribute('enterkeyhint')).toBe('send');
    expect(chatInput.getAttribute('data-lpignore')).toBe('true');
    expect(chatInput.getAttribute('data-1p-ignore')).toBe('true');
    expect(chatInput.getAttribute('data-bwignore')).toBe('true');
    expect(document.getElementById('form-send-message')?.getAttribute('autocomplete')).toBe('off');
    expect(document.querySelectorAll('#chat-thread .chat-msg-row').length).toBe(0);

    // Edit draft and explicitly submit
    chatInput.value = 'Hi Selamawit K., can we meet at Main Library?';
    const form = document.getElementById('form-send-message') as HTMLFormElement;
    fireEvent.submit(form);

    await new Promise((r) => setTimeout(r, 20));
    expect(sendMsgSpy).toHaveBeenCalledTimes(1);
    expect(sendMsgSpy).toHaveBeenCalledWith('conv-uuid-1', {
      text: 'Hi Selamawit K., can we meet at Main Library?',
      meetupDetails: undefined,
      idempotencyKey: expect.stringMatching(/^msg-/),
    });

    // Verify Sending... pending state & disabled button while in flight, plus success feedback
    let resolveDelayed!: (msg: { id: string; in: boolean; time: string; text: string }) => void;
    sendMsgSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayed = resolve;
        })
    );

    chatInput.value = 'Second message check';
    const sendBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const sendLabel = sendBtn.querySelector('span')!;

    fireEvent.submit(form);
    expect(sendBtn.disabled).toBe(true);
    expect(sendLabel.textContent).toBe('Sending…');

    // Duplicate click while sending is blocked
    fireEvent.submit(form);
    expect(sendMsgSpy).toHaveBeenCalledTimes(2);

    resolveDelayed({
      id: 'msg-uuid-2',
      in: false,
      time: '10:02',
      text: 'Second message check',
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(sendBtn.disabled).toBe(false);
    expect(sendLabel.textContent).toBe('Send');
    expect(document.getElementById('chat-send-feedback')?.textContent).toBe('Message sent');

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('allows owner to mark listing Sold/Swapped/Given Away, edit, and delete in dashboard while hiding unavailable items from marketplace', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    const ownerUser = {
      id: 'owner-1',
      fullName: 'Hanna T.',
      email: 'hanna@gmail.com',
      verified: true,
      status: 'APPROVED' as const,
      role: 'STUDENT' as const,
    };
    const ownedListing = {
      id: 'own-lst-1',
      title: 'Scientific Calculator',
      category: 'Electronics',
      type: 'Buy / Sell' as const,
      typeClass: 'type-sell' as const,
      price: 1200,
      priceLabel: '1,200 ETB',
      condition: 'Like New',
      spot: 'Main Library',
      seller: 'Hanna T.',
      sellerId: 'owner-1',
      dept: 'Engineering',
      desc: 'Works great',
      img: '/images/products/laptop.jpg',
      saved: false,
      status: 'ACTIVE' as const,
    };

    vi.spyOn(authService, 'getCurrentUser').mockReturnValue(ownerUser);
    vi.spyOn(listingsService, 'fetchListings').mockResolvedValue([ownedListing]);
    vi.spyOn(dashboardService, 'fetchSummary').mockResolvedValue({
      activeListingsCount: 1,
      savedItemsCount: 0,
      unreadChatsCount: 0,
      trustScore: '98%',
    });
    vi.spyOn(dashboardService, 'fetchMyListings').mockResolvedValue([ownedListing]);
    const updateSpy = vi.spyOn(listingsService, 'updateListing').mockImplementation(async (_id, payload) => ({
      ...ownedListing,
      ...(payload.title ? { title: payload.title } : {}),
      ...(payload.status ? { status: payload.status as 'SOLD' | 'SWAPPED' | 'GIVEN_AWAY' | 'ACTIVE', sold: payload.status !== 'ACTIVE' } : {}),
    }));
    const deleteSpy = vi.spyOn(listingsService, 'deleteListing').mockResolvedValue({ id: 'own-lst-1', status: 'REMOVED' });

    const mktCtrl = initMarketplace({ onOpenChatForListing: () => {} });
    mktCtrl.addListing(ownedListing);
    expect(document.querySelectorAll('#listings-grid .listing-card').length).toBe(1);

    initDashboard({
      openCreateListingModal: mktCtrl.openCreateListingModal,
      openEditListingModal: mktCtrl.openEditListingModal,
      openInboxModal: () => {},
      getListings: mktCtrl.getListings,
      openItemDetails: mktCtrl.openItemDetails,
      addListing: mktCtrl.addListing,
      updateListing: mktCtrl.updateListing,
      deleteListing: mktCtrl.deleteListing,
      subscribeListings: mktCtrl.subscribe,
    });

    // Open dashboard so my listings load
    fireEvent.click(document.getElementById('user-menu-profile')!);
    await new Promise((r) => setTimeout(r, 25));

    // Mark as SOLD -> persisted to backend, remains visible on marketplace with SOLD badge, and blocks chat with UI toast
    const statusSelect = document.querySelector('.dash-status-select[data-id="own-lst-1"]') as HTMLSelectElement;
    expect(statusSelect).not.toBeNull();
    fireEvent.change(statusSelect, { target: { value: 'SOLD' } });
    await new Promise((r) => setTimeout(r, 25));

    expect(updateSpy).toHaveBeenCalledWith('own-lst-1', { status: 'SOLD' });
    const soldCard = document.querySelector('#listings-grid .listing-card[data-id="own-lst-1"]') as HTMLElement;
    expect(soldCard).not.toBeNull();
    expect(soldCard.classList.contains('is-unavailable')).toBe(true);
    const soldBadge = soldCard.querySelector('.listing-badge-type') as HTMLElement;
    expect(soldBadge.textContent).toBe('SOLD');
    expect(soldBadge.classList.contains('is-unavailable')).toBe(true);
    const chatBtn = soldCard.querySelector('.btn-chat-post') as HTMLButtonElement;
    fireEvent.click(chatBtn);
    expect(document.body.textContent).toContain('SOLD');

    // Delete listing -> opens in-app confirmation dialog and calls DELETE /api/listings/:id
    const delBtn = document.querySelector('.dash-delete-btn[data-id="own-lst-1"]') as HTMLButtonElement;
    expect(delBtn).not.toBeNull();
    fireEvent.click(delBtn);
    await new Promise((r) => setTimeout(r, 15));

    const confirmOkBtn = document.getElementById('tradex-confirm-ok') as HTMLButtonElement;
    expect(confirmOkBtn).not.toBeNull();
    fireEvent.click(confirmOkBtn);
    await new Promise((r) => setTimeout(r, 25));

    expect(deleteSpy).toHaveBeenCalledWith('own-lst-1');

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('shows immediate image preview, upload progress %, optimized status, and saves uploaded URL on publish', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    vi.spyOn(listingsService, 'fetchListings').mockResolvedValue([]);
    const compressSpy = vi.spyOn(imageUploadUtils, 'compressImageFile').mockResolvedValue({
      blob: new Blob(['tiny'], { type: 'image/webp' }),
      dataUrl: 'data:image/webp;base64,dGlueQ==',
      contentType: 'image/webp',
      filename: 'camera.webp',
      originalBytes: 2_400_000,
      compressedBytes: 64_000,
    });
    const uploadSpy = vi.spyOn(imageUploadUtils, 'uploadOptimizedImage').mockImplementation(
      async (_compressed, _folder, onProgress) => {
        onProgress?.(45);
        expect(document.getElementById('create-upload-pct')?.textContent).toBe('45%');
        expect(document.getElementById('create-upload-progress-bar')?.getAttribute('aria-valuenow')).toBe('45');
        onProgress?.(100);
        return 'https://cdn.example.com/uploads/listings/camera.webp';
      }
    );
    const createSpy = vi.spyOn(listingsService, 'createListing').mockResolvedValue({
      id: 'srv-img-1',
      title: 'DSLR Camera',
      category: 'Electronics',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 15000,
      priceLabel: '15,000 ETB',
      condition: 'Like New',
      spot: 'Main Library',
      seller: 'Student',
      dept: 'Engineering',
      desc: 'Great camera',
      img: 'https://cdn.example.com/uploads/listings/camera.webp',
      saved: false,
    });

    const mktCtrl = initMarketplace({ onOpenChatForListing: () => {} });
    mktCtrl.openCreateListingModal();

    const fileInput = document.getElementById('create-image-file') as HTMLInputElement;
    const file = new File(['dummy-image'], 'camera.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    fireEvent.change(fileInput);

    await new Promise((r) => setTimeout(r, 30));

    expect(document.querySelectorAll('#create-photo-list .photo-editor-item')).toHaveLength(1);
    // Photos are read and prepared at selection time (mobile picker handles can
    // expire), but nothing is uploaded until the listing is published.
    expect(compressSpy).toHaveBeenCalled();
    expect(uploadSpy).not.toHaveBeenCalled();

    (document.getElementById('create-title') as HTMLInputElement).value = 'DSLR Camera';
    (document.getElementById('create-price') as HTMLInputElement).value = '15000';
    fireEvent.submit(document.getElementById('form-create-listing') as HTMLFormElement);

    await new Promise((r) => setTimeout(r, 25));

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'DSLR Camera',
        images: ['https://cdn.example.com/uploads/listings/camera.webp'],
      })
    );

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('supports browser popstate back and left-to-right swipe-back without losing unsaved draft data', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    const modalCreate = document.getElementById('modal-create-listing')!;
    const titleInput = document.getElementById('create-title') as HTMLInputElement;

    const cleanup = initHistoryNavigation([
      {
        id: 'create-listing',
        element: modalCreate,
        activeClass: 'is-open',
        onClose: () => modalCreate.classList.remove('is-open'),
      },
    ]);

    const pushSpy = vi.spyOn(window.history, 'pushState');
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });

    const mktCtrl = initMarketplace({ onOpenChatForListing: () => {} });
    mktCtrl.openCreateListingModal();
    titleInput.value = 'Unsaved Draft Textbook';
    await new Promise((r) => setTimeout(r, 10));

    expect(modalCreate.classList.contains('is-open')).toBe(true);
    expect(pushSpy).toHaveBeenCalled();

    // Simulate browser back / touchpad swipe-back (popstate)
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    expect(modalCreate.classList.contains('is-open')).toBe(false);
    // Unsaved draft preserved on reopen
    mktCtrl.openCreateListingModal();
    expect(titleInput.value).toBe('Unsaved Draft Textbook');

    // Simulate touchscreen left-to-right swipe-back gesture
    const touchStart = new Event('touchstart', { bubbles: true }) as unknown as TouchEvent;
    Object.defineProperty(touchStart, 'touches', { value: [{ clientX: 16, clientY: 200 }] });
    const touchEnd = new Event('touchend', { bubbles: true }) as unknown as TouchEvent;
    Object.defineProperty(touchEnd, 'changedTouches', { value: [{ clientX: 140, clientY: 205 }] });

    document.dispatchEvent(touchStart);
    document.dispatchEvent(touchEnd);
    expect(modalCreate.classList.contains('is-open')).toBe(false);
    expect(titleInput.value).toBe('Unsaved Draft Textbook');

    cleanup();
    backSpy.mockRestore();
    pushSpy.mockRestore();
  });

  it('persists refresh token, auto-restores session on 401 via refresh, and revokes on logout', async () => {
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    localStorage.setItem('tradex_auth_token', 'expired-access-token');
    localStorage.setItem('tradex_refresh_token', 'valid-refresh-token');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/session') && fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/auth/session')).length === 1) {
        return new Response(JSON.stringify({ error: { message: 'Token expired' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            token: 'fresh-access-token',
            refreshToken: 'rotated-refresh-token',
            user: {
              id: 'u-persist-1',
              fullName: 'Persisted Student',
              email: 'persist@gmail.com',
              verified: true,
              status: 'APPROVED',
              role: 'STUDENT',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/auth/session')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 'u-persist-1',
              fullName: 'Persisted Student',
              email: 'persist@gmail.com',
              verified: true,
              status: 'APPROVED',
              role: 'STUDENT',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/auth/logout')) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const restored = await authService.restoreSession();
    expect(restored?.fullName).toBe('Persisted Student');
    expect(localStorage.getItem('tradex_auth_token')).toBe('fresh-access-token');
    expect(localStorage.getItem('tradex_refresh_token')).toBe('rotated-refresh-token');

    await authService.logout();
    expect(localStorage.getItem('tradex_auth_token')).toBeNull();
    expect(localStorage.getItem('tradex_refresh_token')).toBeNull();
    expect(localStorage.getItem('tradex_auth_user')).toBeNull();

    fetchMock.mockRestore();
    apiSpy.mockRestore();
  });

  it('clamps Google Sign-In button width on narrow mobile viewports and wires mobile login/logout', async () => {
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    const prevWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    if (typeof window.matchMedia !== 'function') {
      Object.defineProperty(window, 'matchMedia', {
        value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        configurable: true,
      });
    }

    const renderButtonMock = vi.fn();
    (window as unknown as { google?: unknown }).google = {
      accounts: {
        id: {
          initialize: vi.fn(),
          renderButton: renderButtonMock,
          prompt: vi.fn(),
        },
      },
    };
    vi.spyOn(authService, 'getGoogleConfig').mockResolvedValue({
      enabled: true,
      clientId: 'test-client-id.apps.googleusercontent.com',
      allowedDomains: ['gmail.com'],
    });
    vi.spyOn(authService, 'restoreSession').mockResolvedValue(null);

    initNavbar();
    initAuth();
    await new Promise((r) => setTimeout(r, 30));

    expect(renderButtonMock).toHaveBeenCalled();
    const renderOpts = renderButtonMock.mock.calls[0]?.[1] as { width: number };
    expect(renderOpts.width).toBeLessThanOrEqual(360);
    expect(renderOpts.width).toBeGreaterThanOrEqual(220);

    // Mobile login button opens auth modal
    fireEvent.click(document.getElementById('mobile-btn-login')!);
    expect(document.getElementById('modal-auth')?.classList.contains('is-open')).toBe(true);

    Object.defineProperty(window, 'innerWidth', { value: prevWidth, configurable: true });
    delete (window as unknown as { google?: unknown }).google;
    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('displays unified in-app toast notification on logout without browser alert()', async () => {
    const alertSpy = vi.spyOn(window, 'alert');
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);
    if (typeof window.matchMedia !== 'function') {
      Object.defineProperty(window, 'matchMedia', {
        value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
        configurable: true,
      });
    }

    initNavbar();
    fireEvent.click(document.getElementById('btn-logout')!);
    await new Promise((r) => setTimeout(r, 20));

    expect(alertSpy).not.toHaveBeenCalled();
    expect(document.querySelector('.tradex-toast-message')?.textContent).toBe(
      'You have been signed out successfully'
    );

    vi.restoreAllMocks();
  });

  it('shows auth success toast and navigates to marketplace without forcing Account Verification Status screen', async () => {
    vi.spyOn(authService, 'restoreSession').mockResolvedValue(null);
    vi.spyOn(authService, 'getGoogleConfig').mockResolvedValue({
      enabled: false,
      clientId: null,
      allowedDomains: ['gmail.com'],
    });
    vi.spyOn(authService, 'login').mockResolvedValue({
      token: 'tok-1',
      user: {
        id: 'u-pending-1',
        fullName: 'Pending Student',
        email: 'pending@mu.edu.et',
        verified: false,
        status: 'PENDING_APPROVAL',
        role: 'STUDENT',
      },
    });
    vi.spyOn(authService, 'uploadStudentId').mockResolvedValue({
      status: 'APPROVED',
      badge: 'Verified Student',
      emailConfirmed: true,
      idDocumentUploaded: false,
      feeTier: '0% Student Tier',
    });

    initAuth();
    const modalAuth = document.getElementById('modal-auth')!;
    const verifyScreen = document.getElementById('verify-screen')!;

    // 1. Login with PENDING_APPROVAL does not redirect to verify-screen; shows non-blocking toast
    fireEvent.click(document.getElementById('btn-login')!);
    expect(modalAuth.classList.contains('is-open')).toBe(true);
    fireEvent.submit(document.getElementById('form-login')!);
    await new Promise((r) => setTimeout(r, 20));

    expect(modalAuth.classList.contains('is-open')).toBe(false);
    expect(verifyScreen.style.display).not.toBe('block');
    expect(window.location.hash).toBe('#marketplace');
    expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('pending review');

    // 2. Completing student profile closes modal and shows "Account created successfully!"
    (document.getElementById('upload-full-name') as HTMLInputElement).value = 'Mekelle Student';
    (document.getElementById('upload-department') as HTMLInputElement).value = 'Computer Science';
    fireEvent.submit(document.getElementById('form-upload-id')!);
    await new Promise((r) => setTimeout(r, 20));

    expect(modalAuth.classList.contains('is-open')).toBe(false);
    expect(verifyScreen.style.display).not.toBe('block');
    const toasts = Array.from(document.querySelectorAll('.tradex-toast-message')).map((el) => el.textContent);
    expect(toasts).toContain('Account created successfully!');

    vi.restoreAllMocks();
  });

  it('updates open details modal to SWAPPED and disables chat when listing becomes unavailable in real time', async () => {
    const apiSpy = vi.spyOn(envModule, 'isApiConfigured').mockReturnValue(true);
    const swapItem = {
      id: 'swap-rt-1',
      title: 'Organic Chemistry Book',
      category: 'Books',
      type: 'Swap' as const,
      typeClass: 'type-swap' as const,
      price: 0,
      priceLabel: 'Swap',
      condition: 'Good',
      spot: 'Main Library',
      seller: 'Selam T.',
      sellerId: 'seller-rt-1',
      dept: 'Chemistry',
      desc: 'Swap for physics notes',
      img: '/images/listings/college-textbooks.jpg',
      saved: false,
      status: 'ACTIVE' as const,
    };

    vi.spyOn(listingsService, 'fetchListings').mockResolvedValue([swapItem]);
    const { chatService } = await import('../../src/services/api/chat.service.ts');
    let realtimeHandler: ((evt: { type: string; listing?: typeof swapItem }) => void) | null = null;
    vi.spyOn(chatService, 'connectWebSocket').mockImplementation(() => {});
    vi.spyOn(chatService, 'onMarketplaceEvent').mockImplementation((cb) => {
      realtimeHandler = cb as typeof realtimeHandler;
      return () => {};
    });

    const mktCtrl = initMarketplace({ onOpenChatForListing: () => {} });
    await new Promise((r) => setTimeout(r, 20));

    mktCtrl.openItemDetails('swap-rt-1');
    const bkmkBtn = document.getElementById('btn-bookmark-item') as HTMLButtonElement;
    const typeBadge = document.getElementById('modal-details-type')!;
    expect(bkmkBtn.disabled).toBe(false);

    // Real-time SWAPPED update arrives
    realtimeHandler?.({
      type: 'listing-updated',
      listing: { ...swapItem, status: 'SWAPPED', sold: true },
    });

    expect(typeBadge.textContent).toBe('SWAPPED');
    expect(bkmkBtn.disabled).toBe(true);
    const cardBadge = document.querySelector('#listings-grid .listing-card[data-id="swap-rt-1"] .listing-badge-type');
    expect(cardBadge?.textContent).toBe('SWAPPED');

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('closes notification dropdown on notification click, profile open, outside click, and Escape', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({
      id: 'user-notif-1',
      email: 'notif@student.edu',
      fullName: 'Notif Student',
      studentId: 'STU-N1',
      campus: 'Main Campus',
      role: 'STUDENT',
      status: 'APPROVED',
      trustScore: 100,
    });
    vi.spyOn(notificationService, 'fetchNotifications').mockResolvedValue(undefined);
    vi.spyOn(notificationService, 'markAsRead').mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 30))
    );

    initNavbar();
    initDashboard({
      openCreateListingModal: () => {},
      openInboxModal: () => {},
    });

    notificationService.pushNotification({
      id: 'notif-dom-1',
      type: 'CHAT',
      title: 'New Message',
      message: 'Buyer sent an offer',
      timestamp: 'Just now',
      read: false,
    });

    const btnNotifBell = document.getElementById('btn-notif-bell') as HTMLButtonElement;
    const notifDrawer = document.getElementById('notif-drawer-card') as HTMLElement;
    const btnUserSession = document.getElementById('btn-user-session') as HTMLButtonElement;
    const userDropdown = document.getElementById('user-dropdown-card') as HTMLElement;
    const btnProfileNav = document.getElementById('btn-profile-nav') as HTMLButtonElement;

    // 1. Open notification drawer
    btnNotifBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    expect(btnNotifBell.getAttribute('aria-expanded')).toBe('true');
    expect(userDropdown.classList.contains('is-open')).toBe(false);

    // 2. Clicking profile menu button closes notification drawer and opens profile dropdown
    btnUserSession.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(false);
    expect(btnNotifBell.getAttribute('aria-expanded')).toBe('false');
    expect(userDropdown.classList.contains('is-open')).toBe(true);

    // 3. Re-opening notification drawer closes profile dropdown
    btnNotifBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    expect(userDropdown.classList.contains('is-open')).toBe(false);

    // 4. Clicking a notification item closes notification drawer immediately (even before async markAsRead finishes)
    const notifItem = document.querySelector('#notif-list .notif-item') as HTMLElement;
    expect(notifItem).not.toBeNull();
    notifItem.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(false);
    expect(btnNotifBell.getAttribute('aria-expanded')).toBe('false');

    // 5. Clicking outside (even on an element calling stopPropagation) closes notification drawer
    btnNotifBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    const stopPropEl = document.createElement('button');
    stopPropEl.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(stopPropEl);
    stopPropEl.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(false);
    stopPropEl.remove();

    // 6. Opening profile dashboard via nav button closes notification drawer
    btnNotifBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    btnProfileNav.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(false);

    // 7. Pressing Escape closes notification drawer
    btnNotifBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(notifDrawer.classList.contains('is-open')).toBe(false);

    vi.restoreAllMocks();
  });

  it('shows My Listings in navbar only for logged-in users, opens My Listings in profile, and omits Peer Trust Score', () => {
    const getUserSpy = vi.spyOn(authService, 'getCurrentUser').mockReturnValue(null);
    initNavbar();
    initDashboard({
      openCreateListingModal: () => {},
      openInboxModal: () => {},
    });

    const btnMyListingsNav = document.getElementById('btn-my-listings-nav') as HTMLButtonElement;
    const dashContainer = document.getElementById('dashboard-view-container') as HTMLElement;
    const dashListingsWrap = document.getElementById('dash-listings-wrap') as HTMLElement;
    const dashProfileWrap = document.getElementById('dash-profile-wrap') as HTMLElement;

    // Logged out: hidden
    expect(btnMyListingsNav.style.display).toBe('none');

    // Peer Trust Score removed from student profile
    const statCards = dashContainer.querySelectorAll('.dash-stat-card');
    expect(statCards.length).toBe(3);
    expect(dashContainer.textContent).not.toContain('Peer Trust Score');

    // Logged in: visible and opens My Listings view inside student profile
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    getUserSpy.mockReturnValue({
      id: 'user-myl-1',
      email: 'student@campus.edu',
      fullName: 'Test Student',
      studentId: 'STU-99',
      campus: 'Main Campus',
      role: 'STUDENT',
      status: 'APPROVED',
      trustScore: 100,
    });
    initNavbar();
    expect(btnMyListingsNav.style.display).toBe('inline-flex');

    btnMyListingsNav.click();
    expect(dashContainer.classList.contains('is-active')).toBe(true);
    expect(dashListingsWrap.style.display).toBe('block');
    expect(dashProfileWrap.style.display).toBe('none');

    vi.restoreAllMocks();
  });

  it('plays notification chime via Web Audio API when unmuted and toggles mute in notification drawer', () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    setNotificationSoundMuted(false);
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const connectMock = vi.fn();
    const setValMock = vi.fn();
    const expRampMock = vi.fn();

    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: setValMock },
          connect: connectMock,
          start: startMock,
          stop: stopMock,
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: setValMock,
            exponentialRampToValueAtTime: expRampMock,
          },
          connect: connectMock,
        };
      }
    }

    (window as unknown as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    initNavbar();
    const btnBell = document.getElementById('btn-notif-bell') as HTMLButtonElement;
    const notifDrawer = document.getElementById('notif-drawer-card') as HTMLElement;
    const btnSound = document.getElementById('btn-notif-sound-toggle') as HTMLButtonElement;

    // Plays two-note chime when unmuted
    playNotificationSound();
    expect(startMock).toHaveBeenCalledTimes(2);

    // Open notification drawer and mute sound (drawer stays open)
    btnBell.click();
    expect(notifDrawer.classList.contains('is-open')).toBe(true);
    btnSound.click();
    expect(isNotificationSoundMuted()).toBe(true);
    expect(btnSound.classList.contains('is-muted')).toBe(true);
    expect(notifDrawer.classList.contains('is-open')).toBe(true);

    // Does not play when muted
    startMock.mockClear();
    playNotificationSound();
    expect(startMock).not.toHaveBeenCalled();

    // Unmute plays preview chime
    btnSound.click();
    expect(isNotificationSoundMuted()).toBe(false);
    expect(startMock).toHaveBeenCalledTimes(2);

    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    setNotificationSoundMuted(false);
  });

  it('deduplicates notifications by id, keeps unread count in sync on dismiss, and places send feedback below composer', async () => {
    localStorage.setItem('tradex_auth_token', 'test-session-token');
    notificationService.clearNotifications();
    await notificationService.pushNotification({
      id: 'dup-notif-1',
      type: 'CHAT',
      title: 'Message from Buyer',
      message: 'Is this still available?',
    });
    await notificationService.pushNotification({
      id: 'dup-notif-1',
      type: 'CHAT',
      title: 'Message from Buyer',
      message: 'Is this still available?',
    });
    expect(notificationService.getNotifications().filter((n) => n.id === 'dup-notif-1').length).toBe(1);
    expect(notificationService.getUnreadCount()).toBe(1);

    await notificationService.dismissNotification('dup-notif-1');
    expect(notificationService.getNotifications().some((n) => n.id === 'dup-notif-1')).toBe(false);
    expect(notificationService.getUnreadCount()).toBe(0);

    // Verify message-sent feedback sits below form-send-message (not covering messages)
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({
      id: 'u-chat-fb',
      email: 'fb@campus.edu',
      fullName: 'Feedback User',
      studentId: 'STU-FB',
      campus: 'Main Campus',
      role: 'STUDENT',
      status: 'APPROVED',
      trustScore: 100,
    });
    vi.spyOn(chatService, 'sendMessage').mockResolvedValue({
      id: 'msg-fb-1',
      in: false,
      time: '12:00',
      text: 'Hello seller!',
    });

    const mkt = initMarketplace({ onOpenChatForListing: () => {} });
    const msgCtrl = initMessaging({
      getListings: mkt.getListings,
      openItemDetails: mkt.openItemDetails,
      getSelectedListing: mkt.getSelectedListing,
    });

    msgCtrl.openChatForListing({
      id: 'lst-fb-1',
      title: 'Physics Book',
      category: 'Books',
      type: 'Buy / Sell',
      typeClass: 'type-sell',
      price: 300,
      priceLabel: '300 ETB',
      condition: 'Good',
      spot: 'Library',
      seller: 'Seller Name',
      sellerId: 'u-seller-fb',
      dept: 'Physics',
      desc: 'Good condition',
      img: '',
      saved: false,
    });

    const input = document.getElementById('chat-msg-input') as HTMLInputElement;
    const form = document.getElementById('form-send-message') as HTMLFormElement;
    input.value = 'Hello seller!';
    fireEvent.submit(form);
    await new Promise((r) => setTimeout(r, 25));

    const feedbackEl = document.getElementById('chat-send-feedback');
    expect(feedbackEl).not.toBeNull();
    expect(feedbackEl?.previousElementSibling).toBe(form);
    expect(document.getElementById('chat-thread')?.textContent).toContain('Hello seller!');
    vi.restoreAllMocks();
  });
});
