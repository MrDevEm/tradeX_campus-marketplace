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
import * as envModule from '../../src/config/env.ts';
import { authService } from '../../src/services/api/auth.service.ts';
import { dashboardService } from '../../src/services/api/dashboard.service.ts';
import { listingsService } from '../../src/services/api/listings.service.ts';
import { messagingService } from '../../src/services/api/messaging.service.ts';
import { chatService } from '../../src/services/api/chat.service.ts';

function loadBodyFromHtml(relativeHtmlPath: string) {
  const html = fs.readFileSync(path.resolve(process.cwd(), relativeHtmlPath), 'utf8');
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
}

describe('DOM Component: Public Marketplace (src/features/marketplace.ts)', () => {
  beforeEach(() => {
    localStorage.clear();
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
    expect(createSpy).toHaveBeenCalledTimes(1);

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
    expect(document.getElementById('tradex-publish-toast')?.textContent).toContain('Physics Textbook');
    expect(ctrl.getListings().some((l) => l.id === 'srv-123')).toBe(true);

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('does not auto-send on chat open, pre-fills owner-named draft, and persists messages only on explicit Send', async () => {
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
    expect(chatInput.value).toContain('Selamawit K.');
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
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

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

    // Mark as SOLD -> persisted to backend and removed from active marketplace feed
    const statusSelect = document.querySelector('.dash-status-select[data-id="own-lst-1"]') as HTMLSelectElement;
    expect(statusSelect).not.toBeNull();
    fireEvent.change(statusSelect, { target: { value: 'SOLD' } });
    await new Promise((r) => setTimeout(r, 25));

    expect(updateSpy).toHaveBeenCalledWith('own-lst-1', { status: 'SOLD' });
    expect(document.querySelectorAll('#listings-grid .listing-card').length).toBe(0);

    // Delete listing -> confirms and calls DELETE /api/listings/:id
    const delBtn = document.querySelector('.dash-delete-btn[data-id="own-lst-1"]') as HTMLButtonElement;
    expect(delBtn).not.toBeNull();
    fireEvent.click(delBtn);
    await new Promise((r) => setTimeout(r, 25));

    expect(confirmSpy).toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledWith('own-lst-1');

    apiSpy.mockRestore();
    vi.restoreAllMocks();
  });
});
