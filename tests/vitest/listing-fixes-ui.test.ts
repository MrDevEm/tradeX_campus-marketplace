import { chatService } from '../../src/services/api/chat.service';
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
vi.mock('../../src/config/env', () => ({ isApiConfigured: () => true, ENV: { apiBaseUrl: 'http://localhost:3001/api', requestTimeoutMs: 60000 } }));
import { initMarketplace } from '../../src/features/marketplace';
import { initDashboard } from '../../src/features/dashboard';
import { listingsService } from '../../src/services/api/listings.service';
import { dashboardService } from '../../src/services/api/dashboard.service';
import { authService } from '../../src/services/api/auth.service';
import type { Listing } from '../../src/types/marketplace';

const item: Listing = { id: 'saved-book', title: 'Saved textbook', category: 'Books', type: 'Buy / Sell', typeClass: 'type-sell', price: 100, priceLabel: '100 ETB', condition: 'Good', spot: 'Main Library Plaza', seller: 'Seller', sellerId: 'seller', dept: '', desc: '', img: '/images/products/book.png', saved: true };
beforeEach(() => {
  vi.spyOn(chatService, 'connectWebSocket').mockImplementation(() => {});
  history.replaceState(null, '', '/');
  localStorage.clear(); localStorage.setItem('tradex_auth_token', 'token');
  const doc = new DOMParser().parseFromString(fs.readFileSync('index.html', 'utf8'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ id: 'buyer', fullName: 'Buyer', email: 'buyer@mu.edu.et', status: 'APPROVED', verified: true, role: 'STUDENT' });
  vi.spyOn(listingsService, 'fetchSavedListings').mockResolvedValue([structuredClone(item)]);
  vi.spyOn(listingsService, 'fetchListings').mockResolvedValue([structuredClone(item)]);
  vi.spyOn(listingsService, 'fetchListing').mockResolvedValue(structuredClone(item));
  vi.spyOn(listingsService, 'fetchSeller').mockResolvedValue({ displayName: 'Seller', department: null, verifiedStudent: false, publicContact: null, otherListings: [] });
  vi.spyOn(dashboardService, 'fetchSummary').mockResolvedValue({ activeListingsCount: 0, savedItemsCount: 1, unreadChatsCount: 0, trustScore: '98%' });
  vi.spyOn(dashboardService, 'fetchMyListings').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe('Listing and saved-item regressions', () => {
  it('immediately removes the last saved item and count even when details fetched a separate object', async () => {
    const marketplace = initMarketplace({ onOpenChatForListing: vi.fn() });
    initDashboard({ openCreateListingModal: marketplace.openCreateListingModal, openInboxModal: vi.fn(), getListings: marketplace.getListings, openItemDetails: marketplace.openItemDetails, subscribeListings: marketplace.subscribe, updateListing: marketplace.updateListing });
    await vi.waitFor(() => expect(marketplace.getListings()).toHaveLength(1));
    document.getElementById('user-menu-profile')!.click();
    await vi.waitFor(() => expect(document.getElementById('dash-nav-saved-label')!.textContent).toBe('Saved Items (1)'));
    document.getElementById('dash-nav-saved')!.click();
    marketplace.openItemDetails(item.id);
    await vi.waitFor(() => expect(listingsService.fetchListing).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.mocked(listingsService.fetchSavedListings).mockResolvedValue([]);
    vi.spyOn(listingsService, 'toggleSaveListing').mockResolvedValue({ saved: false });
    document.getElementById('btn-bookmark-item')!.click();
    await vi.waitFor(() => expect(document.getElementById('dash-nav-saved-label')!.textContent).toBe('Saved Items (0)'));
    expect(document.getElementById('dash-saved-wrap')!.textContent).toContain('No saved items yet');
  });
  it('hides and disables price for Swap and Giveaway, and requires only Swap description', () => {
    initMarketplace({ onOpenChatForListing: vi.fn() });
    const type = document.getElementById('create-type') as HTMLSelectElement;
    const price = document.getElementById('create-price') as HTMLInputElement;
    const desc = document.getElementById('create-desc') as HTMLTextAreaElement;
    for (const value of ['Swap', 'Giveaway']) {
      price.value = '250'; type.value = value; type.dispatchEvent(new Event('change'));
      expect(price.disabled).toBe(true); expect(price.value).toBe('0');
      expect(price.closest('.form-group')!.hasAttribute('hidden')).toBe(true);
      expect(desc.required).toBe(value === 'Swap');
    }
    type.value = 'Buy / Sell'; type.dispatchEvent(new Event('change'));
    expect(price.disabled).toBe(false); expect(desc.required).toBe(false);
  });
  it('does not render legacy locations on cards or details, and removes staff location inputs', async () => {
    const marketplace = initMarketplace({ onOpenChatForListing: vi.fn() });
    await vi.waitFor(() => expect(marketplace.getListings()).toHaveLength(1));
    expect(document.querySelector('.listing-meeting-spot')).toBeNull();
    marketplace.openItemDetails(item.id);
    expect(document.getElementById('modal-details')!.textContent).not.toContain('Main Library Plaza');
    expect(document.getElementById('admin-new-spot')).toBeNull();
    expect(fs.readFileSync('admin/index.html', 'utf8')).not.toContain('id="admin-new-spot"');
  });
});
