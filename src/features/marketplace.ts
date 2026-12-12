import { savedListings } from '../state/savedListings';
import { initListingFormRules } from '../utils/listingFormRules';
import { submitListingReport } from '../services/api/report.service';
import { requireAuthentication } from '../utils/authNavigation';
import { isApiConfigured } from '../config/env';
import { CATEGORIES_DATA } from '../data/marketplaceSeed';
import { adminService, authService, chatService, listingsService } from '../services/api';
import { getStoredAuthToken } from '../services/api/client';
import type { Listing, ListingBadgeClass, ListingSortOrder, ListingType } from '../types/marketplace';
import { escapeHtml } from '../utils/html';
import { initListingPhotos } from '../utils/listingPhotos';
import {
  buildSrcSet,
  CARD_IMAGE_SIZES,
  imageFallbackAttributes,
  setImageSource,
  variantUrl,
} from '../utils/imageVariants';
import { showPromptDialog, showToast } from '../utils/feedback';

export interface MarketplaceController {
  openItemDetails: (id: string) => void;
  openCreateListingModal: () => void;
  openEditListingModal: (listing: Listing) => void;
  getListings: () => Listing[];
  getSelectedListing: () => Listing | undefined;
  addListing: (listing: Listing) => void;
  deleteListing: (id: string) => void;
  updateListing: (id: string, updates: Partial<Listing>) => void;
  subscribe: (fn: () => void) => () => void;
}

interface MarketplaceOptions {
  onOpenChatForListing: (item: Listing) => void;
}

export function initMarketplace(options: MarketplaceOptions): MarketplaceController {
  let marketplaceListings: Listing[] = [];
  let selectedListingForChat: Listing | undefined;

  const catContainer = document.getElementById('categories-grid-container');
  const listingsGrid = document.getElementById('listings-grid');
  const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
  const categoryPills = document.querySelectorAll<HTMLElement>('#filter-category-pills .filter-chip');
  const typeSelect = document.getElementById('filter-type-select') as HTMLSelectElement | null;
  const sortSelect = document.getElementById('filter-sort-select') as HTMLSelectElement | null;

  const modalDetails = document.getElementById('modal-details');
  const btnCloseDetails = document.getElementById('btn-close-details');

  const modalCreate = document.getElementById('modal-create-listing');
  const btnOpenCreateHero = document.getElementById('btn-create-listing-hero');
  const btnOpenCreateFeed = document.getElementById('btn-post-listing-feed');
  const footerPostLink = document.getElementById('footer-post-link');
  const btnCloseCreate = document.getElementById('btn-close-create');
  const formCreate = document.getElementById('form-create-listing') as HTMLFormElement | null;

  const createImageDropzone = document.getElementById('create-image-dropzone');
  const createImageFileInput = document.getElementById('create-image-file') as HTMLInputElement | null;
  const createImagePreviewWrap = document.getElementById('create-image-preview-wrap');
  const createImagePreviewImg = document.getElementById('create-image-preview') as HTMLImageElement | null;
  const createImageLabel = document.getElementById('create-image-label');
  const btnRemoveCreateImage = document.getElementById('btn-remove-create-image');
  const syncListingFormRules = initListingFormRules({
    type: document.getElementById('create-type') as HTMLSelectElement | null,
    price: document.getElementById('create-price') as HTMLInputElement | null,
    description: document.getElementById('create-desc') as HTMLTextAreaElement | null,
    priceUnit: document.getElementById('create-price-unit') as HTMLSelectElement | null,
  });

  let currentCategory = 'all';
  let currentSearch = '';
  let currentType = 'all';
  let currentSort: ListingSortOrder = 'newest';

  function setActiveCategoryFilter(catId: string): void {
    currentCategory = catId;
    categoryPills.forEach((p) => {
      p.classList.toggle('is-active', p.getAttribute('data-category') === catId);
    });
    if (catContainer) {
      catContainer.querySelectorAll('.category-card').forEach((card) => {
        card.classList.toggle('is-active', card.getAttribute('data-cat-id') === catId);
      });
    }
    renderListings();
  }

  function getCategoryItemCount(catId: string): number {
    return marketplaceListings.filter((item) => {
      if (catId === 'Free') return item.type === 'Giveaway' || item.category === 'Free';
      return item.category === catId;
    }).length;
  }

  function updateCategoryCounts(): void {
    if (!catContainer) return;
    catContainer.querySelectorAll<HTMLElement>('.category-card').forEach((card) => {
      const catId = card.getAttribute('data-cat-id');
      const countEl = card.querySelector<HTMLElement>('.category-count');
      if (!catId || !countEl) return;
      const count = getCategoryItemCount(catId);
      countEl.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    });
  }

  if (catContainer) {
    catContainer.innerHTML = CATEGORIES_DATA.map(
      (cat, idx) => {
        const count = getCategoryItemCount(cat.id);
        return `
      <a href="#marketplace" class="category-card" data-cat-id="${escapeHtml(cat.id)}" style="--cat-index: ${idx};">
        <div class="category-icon" aria-hidden="true">${cat.icon}</div>
        <div class="category-text-wrap">
          <div class="category-name">${escapeHtml(cat.name)}</div>
          <div class="category-count">${count} ${count === 1 ? 'item' : 'items'}</div>
        </div>
        <span class="category-explore" aria-hidden="true">
          Browse
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M5 12h14"></path>
            <path d="M13 6l6 6-6 6"></path>
          </svg>
        </span>
      </a>
    `;
      }
    ).join('');

    if ('IntersectionObserver' in window) {
      catContainer.classList.add('animate-ready');
      const catObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              catContainer.classList.add('is-inview');
              catObserver.disconnect();
            }
          });
        },
        { threshold: 0.14 }
      );
      catObserver.observe(catContainer);
    }

    catContainer.querySelectorAll('.category-card').forEach((el) => {
      el.addEventListener('click', () => {
        const catId = el.getAttribute('data-cat-id');
        if (catId) setActiveCategoryFilter(catId);
      });
    });
  }

  function getUnavailableLabel(item: Listing): string {
    if (item.status === 'SWAPPED') return 'SWAPPED';
    if (item.status === 'GIVEN_AWAY') return 'GIVEN AWAY';
    if (item.status === 'REMOVED') return 'UNAVAILABLE';
    if (item.status === 'SOLD') return 'SOLD';
    if (item.type === 'Swap') return 'SWAPPED';
    if (item.type === 'Giveaway') return 'GIVEN AWAY';
    return 'SOLD';
  }

  function applyDetailsAvailabilityState(item: Listing): void {
    const isUnavailable = Boolean(item.sold || (item.status && item.status !== 'ACTIVE'));
    const typeEl = document.getElementById('modal-details-type');
    if (typeEl) {
      if (isUnavailable) {
        typeEl.textContent = getUnavailableLabel(item);
        typeEl.className = 'listing-badge-type is-unavailable';
      } else {
        typeEl.textContent = item.type;
        typeEl.className = 'listing-badge-type ' + item.typeClass;
      }
    }

    const chatBtn = document.getElementById('btn-chat-from-details') as HTMLButtonElement | null;
    if (chatBtn) {
      chatBtn.disabled = isUnavailable;
      chatBtn.textContent = isUnavailable ? 'No Longer Available' : 'Chat with Seller';
    }

    const bkmkBtn = document.getElementById('btn-bookmark-item') as HTMLButtonElement | null;
    if (bkmkBtn) {
      bkmkBtn.disabled = isUnavailable;
    }
  }

  const reportingListings = new Set<string>();
  async function reportListing(id: string): Promise<void> {
    if (!requireAuthentication(() => { void reportListing(id); }, 'Please sign in to report a listing.')) return;
    if (reportingListings.has(id)) return;
    reportingListings.add(id);
    try {
      const reason = await showPromptDialog({ title: 'Report listing', message: 'Tell Campus Safety why this listing needs review.', confirmLabel: 'Submit report' });
      if (reason === null) return;
      if (reason.trim().length < 3) { showToast('Please enter a reason for your report.', 'warning'); return; }
      const report = await submitListingReport(id, reason.trim());
      showToast(report.duplicate ? 'This report is already awaiting review.' : 'Your report has been sent to Campus Safety.', 'success');
    } catch { showToast('Could not submit your report. Please try again.', 'error'); }
    finally { reportingListings.delete(id); }
  }

  let detailRequest = 0;
  const listingUrl = (id: string) => { const url = new URL(window.location.href); url.searchParams.set('listing', id); return url; };
  function openItemDetails(id: string, pushHistory = true): void {
    const request = ++detailRequest;
    if (pushHistory && new URL(window.location.href).searchParams.get('listing') !== id) {
      window.history.pushState({ tradexView: 'details', listingRoute: true }, '', listingUrl(id));
    }
    const cached = marketplaceListings.find(item => item.id === id);
    if (cached) paintItemDetails(cached);
    if (isApiConfigured()) void listingsService.fetchListing(id).then(item => {
      if (request !== detailRequest || !item) return;
      paintItemDetails(item);
    }).catch(error => {
      if (request !== detailRequest) return;
      if (!cached || error?.status === 404) { modalDetails?.classList.remove('is-open'); showToast('This listing is unavailable. Browse other items in the marketplace.', 'info'); }
    });
  }

  window.addEventListener('popstate', () => {
    const id = new URL(window.location.href).searchParams.get('listing');
    if (id) openItemDetails(id, false);
    else { detailRequest++; modalDetails?.classList.remove('is-open'); }
  });
  if (modalDetails) new MutationObserver(() => {
    if (modalDetails.classList.contains('is-open')) return;
    detailRequest++;
    const url = new URL(window.location.href);
    if (url.searchParams.has('listing')) {
      url.searchParams.delete('listing');
      window.history.replaceState({ ...window.history.state, listingRoute: false, tradexView: undefined }, '', url);
    }
  }).observe(modalDetails, { attributes: true, attributeFilter: ['class'] });
  const initialListingId = new URL(window.location.href).searchParams.get('listing');
  if (initialListingId) {
    const base = new URL(window.location.href); base.searchParams.delete('listing');
    window.history.replaceState(window.history.state, '', base);
    openItemDetails(initialListingId);
  }

  let galleryImages: string[] = [];
  let galleryIndex = 0;
  function selectGalleryPhoto(index: number): void {
    if (!galleryImages.length) return;
    galleryIndex = (index + galleryImages.length) % galleryImages.length;
    const image = document.getElementById('modal-details-img') as HTMLImageElement | null;
    if (image) { setImageSource(image, galleryImages[galleryIndex]); image.alt = `${selectedListingForChat?.title || 'Product'} — photo ${galleryIndex + 1} of ${galleryImages.length}`; }
    document.querySelectorAll<HTMLButtonElement>('[data-gallery-index]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.galleryIndex) === galleryIndex)));
  }
  const gallery = document.getElementById('listing-gallery');
  gallery?.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-gallery-index]');
    if (button) selectGalleryPhoto(Number(button.dataset.galleryIndex));
  });
  const detailImage = document.getElementById('modal-details-img');
  if (detailImage) {
    detailImage.tabIndex = 0;
    detailImage.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); selectGalleryPhoto(galleryIndex + (event.key === 'ArrowRight' ? 1 : -1)); }
    });
    let startX = 0, startY = 0;
    detailImage.addEventListener('touchstart', event => { startX = event.touches[0].clientX; startY = event.touches[0].clientY; }, { passive: true });
    detailImage.addEventListener('touchend', event => {
      const dx = event.changedTouches[0].clientX - startX, dy = event.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) selectGalleryPhoto(galleryIndex + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }
  document.getElementById('btn-share-listing')?.addEventListener('click', async () => {
    if (!selectedListingForChat) return;
    const url = listingUrl(selectedListingForChat.id).href;
    try { await navigator.clipboard.writeText(url); showToast('Listing link copied.', 'success'); }
    catch { window.prompt('Copy this listing link:', url); }
  });
  const sellerProfile = document.getElementById('listing-seller-profile');
  sellerProfile?.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-seller-listing], [data-seller-retry]');
    if (button?.dataset.sellerListing) openItemDetails(button.dataset.sellerListing);
    else if (button?.hasAttribute('data-seller-retry') && selectedListingForChat) void loadSeller(selectedListingForChat.id);
  });
  async function loadSeller(id: string): Promise<void> {
    if (!sellerProfile) return;
    sellerProfile.textContent = 'Loading seller information…';
    try {
      const profile = await listingsService.fetchSeller(id);
      if (selectedListingForChat?.id !== id || !profile) return;
      sellerProfile.innerHTML = `<h4>${escapeHtml(profile.displayName)}</h4>
        ${profile.verifiedStudent ? '<span class="seller-verification">Verified student</span>' : ''}
        ${profile.department ? `<p>${escapeHtml(profile.department)}</p>` : ''}
        <p>${profile.publicContact ? `Public contact: ${escapeHtml(profile.publicContact)}` : 'Contact this seller through TradeX chat.'}</p>
        <h5>Other available listings</h5>
        ${profile.otherListings.length ? `<ul>${profile.otherListings.map(listing => `<li><button type="button" data-seller-listing="${escapeHtml(listing.id)}">${escapeHtml(listing.title)} <span>${escapeHtml(listing.priceLabel)}</span></button></li>`).join('')}</ul>` : '<p>No other available listings under this seller profile.</p>'}`;
    } catch {
      if (selectedListingForChat?.id === id) sellerProfile.innerHTML = '<p>Seller information could not load.</p><button type="button" class="btn-view-listing" data-seller-retry>Try again</button>';
    }
  }
  function renderSaveButton(): void {
    const button = document.getElementById('btn-bookmark-item') as HTMLButtonElement | null;
    const item = selectedListingForChat;
    if (!button || !item) return;
    const saved = savedListings.loaded ? savedListings.has(item.id) : item.saved;
    item.saved = saved;
    button.textContent = saved ? 'Saved ✓' : 'Save Item';
    button.setAttribute('aria-label', saved ? 'Remove saved listing' : 'Save listing');
    button.disabled = savedListings.isPending(item.id) || (!saved && Boolean(item.sold || (item.status && item.status !== 'ACTIVE')));
    button.onclick = () => {
      if (!requireAuthentication(() => button.click(), 'Please sign in to save items.')) return;
      button.disabled = true;
      void savedListings.set(item, !item.saved).catch(() => showToast('Could not update your saved items. Please try again.', 'error')).finally(renderSaveButton);
    };
  }

  function paintItemDetails(item: Listing): void {
    if (!modalDetails) return;
    selectedListingForChat = item;
    galleryImages = item.images?.length ? item.images : [item.img];
    if (gallery) gallery.innerHTML = galleryImages.length > 1 ? galleryImages.map((src, index) => `<button type="button" data-gallery-index="${index}" aria-label="View photo ${index + 1} of ${galleryImages.length}" aria-pressed="${index === 0}"><img src="${escapeHtml(variantUrl(src, 'thumb'))}" alt="" loading="lazy" decoding="async" ${imageFallbackAttributes(src)} /></button>`).join('') : '';
    selectGalleryPhoto(0);
    const stock = document.getElementById('listing-stock');
    if (stock) stock.textContent = `${item.quantity ?? 1} available${item.type === 'Buy / Sell' ? ` · ${item.priceUnit === 'BUNDLE' ? 'Price for the whole bundle' : 'Price per item'}` : ''}`;
    void loadSeller(item.id);

    const titleEl = document.getElementById('modal-details-title');
    const imgEl = document.getElementById('modal-details-img') as HTMLImageElement | null;
    const priceEl = document.getElementById('modal-details-price');
    const headingEl = document.getElementById('modal-details-heading');
    const descEl = document.getElementById('modal-details-desc');
    const condEl = document.getElementById('modal-details-cond');
    const sellerEl = document.getElementById('modal-details-seller');

    if (titleEl) titleEl.textContent = item.category + ' — Campus Listing';
    if (imgEl) setImageSource(imgEl, galleryImages[0]);
    if (priceEl) priceEl.textContent = item.priceLabel;
    applyDetailsAvailabilityState(item);
    if (headingEl) headingEl.textContent = item.title;
    if (descEl) descEl.textContent = item.desc;
    if (condEl) condEl.textContent = item.condition;
    if (sellerEl) sellerEl.textContent = item.seller;

    renderSaveButton();

    let reportButton = document.getElementById('btn-report-listing') as HTMLButtonElement | null;
    if (!reportButton) {
      reportButton = document.createElement('button');
      reportButton.id = 'btn-report-listing';
      reportButton.type = 'button';
      reportButton.className = 'btn-view-listing';
      reportButton.textContent = 'Report listing';
      modalDetails.querySelector('.modal-detail-actions')?.appendChild(reportButton);
    }
    reportButton.hidden = Boolean(item.sellerId && item.sellerId === authService.getCurrentUser()?.id);
    reportButton.onclick = () => { void reportListing(item.id); };
    const chatButton = document.getElementById('btn-chat-from-details') as HTMLButtonElement | null;
    if (chatButton) chatButton.onclick = () => { if (!chatButton.disabled) options.onOpenChatForListing(item); };
    modalDetails.classList.add('is-open');
  }

  listingsGrid?.addEventListener('click', event => {
    const id = (event.target as Element).closest<HTMLElement>('[data-open-listing]')?.dataset.openListing;
    if (id) openItemDetails(id);
  });
  listingsGrid?.addEventListener('keydown', event => {
    const target = (event.target as Element).closest<HTMLElement>('[data-open-listing]');
    if (target?.dataset.openListing && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openItemDetails(target.dataset.openListing); }
  });
  function renderListings(): void {
    updateCategoryCounts();
    if (!listingsGrid) return;

    const filtered = marketplaceListings.filter((item) => {
      if (item.status === 'REMOVED') return false;
      if (currentCategory !== 'all') {
        if (currentCategory === 'Books' && item.category !== 'Books') return false;
        if (currentCategory === 'Electronics' && item.category !== 'Electronics') return false;
        if (currentCategory === 'Fashion' && item.category !== 'Fashion') return false;
        if (currentCategory === 'Accessories' && item.category !== 'Accessories') return false;
        if (currentCategory === 'Free' && item.type !== 'Giveaway' && item.category !== 'Free') return false;
        if (currentCategory === 'Other' && item.category !== 'Other') return false;
      }

      if (currentType !== 'all' && item.type !== currentType) {
        return false;
      }

      if (currentSearch.trim()) {
        const q = currentSearch.toLowerCase();
        const match =
          item.title.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          item.seller.toLowerCase().includes(q) ||
          item.dept.toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });

    if (currentSort === 'price-low') {
      filtered.sort((a, b) => a.price - b.price);
    } else if (currentSort === 'price-high') {
      filtered.sort((a, b) => b.price - a.price);
    }

    if (filtered.length === 0) {
      listingsGrid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 48px 24px; background: #ffffff; border-radius: 12px; border: 1px dashed var(--brand-border);">
          <div style="display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 8px; background: #efede6; color: var(--brand-muted); margin-bottom: 12px;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <path d="M21 21l-4.35-4.35"></path>
            </svg>
          </div>
          <h3 style="font-family: var(--font-display); font-size: 18px; font-weight: 500; color: var(--brand-ink); margin-bottom: 8px;">No listings match your search</h3>
          <p style="font-size: 14px; color: var(--brand-muted); margin: 0 auto 20px; max-width: 42ch;">Clear your search or filters to see all campus items.</p>
          <button class="btn-primary-cta" style="height: 40px; font-size: 14px; margin: 0 auto;" id="btn-reset-filters">Clear filters</button>
        </div>
      `;
      const resetBtn = document.getElementById('btn-reset-filters');
      resetBtn?.addEventListener('click', () => {
        currentCategory = 'all';
        currentSearch = '';
        currentType = 'all';
        if (searchInput) searchInput.value = '';
        categoryPills.forEach((p) => p.classList.toggle('is-active', p.getAttribute('data-category') === 'all'));
        if (typeSelect) typeSelect.value = 'all';
        renderListings();
      });
      return;
    }

    listingsGrid.innerHTML = filtered
      .map((item) => {
        const isUnavailable = Boolean(item.sold || (item.status && item.status !== 'ACTIVE'));
        const badgeLabel = isUnavailable ? getUnavailableLabel(item) : item.type;
        const badgeClass = isUnavailable ? 'is-unavailable' : item.typeClass;
        const cardSrcSet = buildSrcSet(item.img);
        return `
      <div class="listing-card${isUnavailable ? ' is-unavailable' : ''}" data-id="${escapeHtml(item.id)}">
        <div class="listing-img-wrap" role="button" tabindex="0" data-open-listing="${escapeHtml(item.id)}" aria-label="View ${escapeHtml(item.title)}">
          <img class="listing-img" src="${escapeHtml(variantUrl(item.img, 'card'))}"${cardSrcSet ? ` srcset="${escapeHtml(cardSrcSet)}" sizes="${CARD_IMAGE_SIZES}"` : ''} alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" width="640" height="480" ${imageFallbackAttributes(item.img)} />
          <span class="listing-badge-type ${escapeHtml(badgeClass)}">${escapeHtml(badgeLabel)}</span>
          <span class="listing-badge-condition">${escapeHtml(item.condition)}</span>
          ${(item.images?.length ?? 0) > 1 ? `<span class="listing-image-count">${item.images!.length} photos</span>` : ''}
        </div>
        <div class="listing-body">
          <div class="listing-price-row">
            <div class="listing-price">${escapeHtml(item.priceLabel)}</div>
            <span class="listing-stock-label">${item.quantity ?? 1} available${item.type === 'Buy / Sell' ? item.priceUnit === 'BUNDLE' ? ' · bundle' : ' · each' : ''}</span>
            <span class="listing-category-text">${escapeHtml(item.category)}</span>
          </div>
          <h3 class="listing-title" role="button" tabindex="0" data-open-listing="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h3>
          <div class="listing-footer">
            <div class="seller-info">
              <div class="seller-avatar">${escapeHtml(item.seller.charAt(0))}</div>
              <div class="seller-text">
                <div class="seller-name">${escapeHtml(item.seller)}</div>
              </div>
            </div>
            <div class="listing-actions">
              <button class="btn-chat-listing btn-chat-post${isUnavailable ? ' is-unavailable' : ''}" data-id="${escapeHtml(item.id)}" aria-label="Chat with ${escapeHtml(item.seller)}"${isUnavailable ? ' aria-disabled="true"' : ''}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                </svg>
                Chat
              </button>
              <button class="btn-view-listing btn-open-item" data-id="${escapeHtml(item.id)}">Details</button>
            </div>
          </div>
        </div>
      </div>
    `;
      })
      .join('');

    listingsGrid.querySelectorAll('.btn-chat-post').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const item = marketplaceListings.find((l) => l.id === id);
        if (!item) return;
        if (item.sold || (item.status && item.status !== 'ACTIVE')) {
          const statusLabel = getUnavailableLabel(item);
          showToast(
            `This listing has already been ${statusLabel} and is no longer accepting new chats.`,
            'warning'
          );
          return;
        }
        options.onOpenChatForListing(item);
      });
    });

    listingsGrid.querySelectorAll('.btn-open-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (id) openItemDetails(id);
      });
    });
  }

  categoryPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const cat = pill.getAttribute('data-category');
      if (cat) setActiveCategoryFilter(cat);
    });
  });

  searchInput?.addEventListener('input', (e) => {
    currentSearch = (e.target as HTMLInputElement).value;
    renderListings();
  });

  typeSelect?.addEventListener('change', (e) => {
    currentType = (e.target as HTMLSelectElement).value;
    renderListings();
  });

  sortSelect?.addEventListener('change', (e) => {
    currentSort = (e.target as HTMLSelectElement).value as ListingSortOrder;
    renderListings();
  });

  btnCloseDetails?.addEventListener('click', () => {
    modalDetails?.classList.remove('is-open');
  });

  function setCreateUploadProgress(
    percent: number | null,
    statusText: string,
    variant: 'uploading' | 'success' | 'error' | null
  ): void {
    if (!createImagePreviewWrap) return;
    let wrap = document.getElementById('create-upload-progress-wrap');
    if (!variant) {
      if (wrap) wrap.style.display = 'none';
      return;
    }
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'create-upload-progress-wrap';
      wrap.style.cssText = 'margin-top:10px;width:100%;';
      wrap.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;margin-bottom:5px;">
          <span id="create-upload-status" role="status" aria-live="polite"></span>
          <span id="create-upload-pct"></span>
        </div>
        <div style="width:100%;height:6px;background:rgba(15,23,42,0.12);border-radius:999px;overflow:hidden;">
          <div id="create-upload-progress-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" style="height:100%;width:0%;background:#047857;transition:width 150ms ease;"></div>
        </div>
      `;
      createImagePreviewWrap.appendChild(wrap);
    }
    wrap.style.display = 'block';
    const statusEl = document.getElementById('create-upload-status');
    const pctEl = document.getElementById('create-upload-pct');
    const barEl = document.getElementById('create-upload-progress-bar');

    const pctValue = percent !== null ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
    if (statusEl) {
      statusEl.textContent = statusText;
      statusEl.style.color =
        variant === 'error' ? '#be123c' : variant === 'success' ? '#047857' : '#334155';
    }
    if (pctEl) {
      pctEl.textContent = percent !== null ? `${pctValue}%` : '';
      pctEl.style.color = variant === 'error' ? '#be123c' : '#475569';
    }
    if (barEl) {
      barEl.style.width = `${pctValue}%`;
      barEl.style.background =
        variant === 'error' ? '#e11d48' : variant === 'success' ? '#10b981' : '#047857';
      barEl.setAttribute('aria-valuenow', String(pctValue));
    }
  }

  function updateCreateImagePreview(src: string, labelText: string): void {
    if (!createImagePreviewImg || !createImagePreviewWrap) return;
    if (src) {
      createImagePreviewImg.src = src;
      createImagePreviewWrap.classList.add('has-image');
      if (labelText && createImageLabel) {
        createImageLabel.textContent = labelText;
      }
    } else {
      createImagePreviewImg.removeAttribute('src');
      createImagePreviewWrap.classList.remove('has-image');
      if (createImageLabel) {
        createImageLabel.textContent = 'Click or drag photo here to upload';
      }
    }
  }

  const photos = initListingPhotos({
    input: createImageFileInput, container: document.getElementById('create-photo-list'), dropzone: createImageDropzone,
    onPreview: src => updateCreateImagePreview(src, src ? 'Primary photo' : ''),
    onChange: () => { pendingPublishKey = null; },
    isLocked: () => isPublishingListing,
  });
  function clearCreateImageSelection(): void {
    photos.reset();
    setCreateUploadProgress(null, '', null);
  }
  btnRemoveCreateImage?.addEventListener('click', clearCreateImageSelection);

  let isPublishingListing = false;
  let pendingPublishKey: string | null = null;
  let editingListingId: string | null = null;

  function generateIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `pub-${crypto.randomUUID()}`;
    }
    return `pub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function showPublishToast(message: string, variant: 'success' | 'error'): void {
    showToast(message, variant);
  }

  function setCreateFormFeedback(message: string, variant: 'error' | 'info' | null): void {
    if (!formCreate) return;
    let feedbackEl = document.getElementById('create-listing-feedback');
    if (!variant || !message) {
      if (feedbackEl) feedbackEl.style.display = 'none';
      return;
    }
    if (!feedbackEl) {
      feedbackEl = document.createElement('div');
      feedbackEl.id = 'create-listing-feedback';
      feedbackEl.setAttribute('role', 'alert');
      const submitBtn = formCreate.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submitBtn && submitBtn.parentNode === formCreate) {
        formCreate.insertBefore(feedbackEl, submitBtn);
      } else {
        formCreate.appendChild(feedbackEl);
      }
    }
    feedbackEl.textContent = message;
    feedbackEl.style.cssText = [
      'display:block',
      'margin-bottom:12px',
      'padding:10px 12px',
      'border-radius:10px',
      'font-size:13px',
      'font-weight:600',
      variant === 'error'
        ? 'background:#FFE4E6;color:#9F1239;border:1px solid #FECDD3;'
        : 'background:#D1FAE5;color:#065F46;border:1px solid #A7F3D0;',
    ].join(';');
  }

  modalCreate?.addEventListener('tradex:resume', () => setCreateFormFeedback('', null));

  function openCreateListingModal(): void {
    if (!requireAuthentication(openCreateListingModal, 'Please sign in to post a listing.')) return;
    const wasEditing = Boolean(editingListingId);
    editingListingId = null;
    if (!pendingPublishKey) {
      pendingPublishKey = generateIdempotencyKey();
    }
    const modalTitle = modalCreate?.querySelector('.modal-title');
    if (modalTitle) modalTitle.textContent = 'Post a Listing';
    const submitBtn = formCreate?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Publish Listing';
    if (wasEditing) {
      formCreate?.reset();
      clearCreateImageSelection();
    }
    syncListingFormRules();
    setCreateFormFeedback('', null);
    modalCreate?.classList.add('is-open');
  }

  function openEditListingModal(listing: Listing): void {
    if (!requireAuthentication(() => openEditListingModal(listing))) return;
    editingListingId = listing.id;
    pendingPublishKey = null;
    const modalTitle = modalCreate?.querySelector('.modal-title');
    if (modalTitle) modalTitle.textContent = 'Edit Listing';
    const submitBtn = formCreate?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Save Changes';

    const titleEl = document.getElementById('create-title') as HTMLInputElement | null;
    const categoryEl = document.getElementById('create-category') as HTMLSelectElement | null;
    const typeEl = document.getElementById('create-type') as HTMLSelectElement | null;
    const priceEl = document.getElementById('create-price') as HTMLInputElement | null;
    const conditionEl = document.getElementById('create-condition') as HTMLSelectElement | null;
    const descEl = document.getElementById('create-desc') as HTMLTextAreaElement | null;

    if (titleEl) titleEl.value = listing.title;
    if (categoryEl) categoryEl.value = listing.category;
    if (typeEl) typeEl.value = listing.type;
    if (priceEl) priceEl.value = String(listing.price ?? 0);
    if (conditionEl) conditionEl.value = listing.condition;
    if (descEl) descEl.value = listing.desc || '';

    clearCreateImageSelection();
    photos.reset(listing.images?.length ? listing.images : [listing.img]);
    const quantity = document.getElementById('create-quantity') as HTMLInputElement | null;
    const unit = document.getElementById('create-price-unit') as HTMLSelectElement | null;
    const contact = document.getElementById('create-public-contact') as HTMLInputElement | null;
    if (quantity) quantity.value = String(listing.quantity ?? 1);
    if (unit) unit.value = listing.priceUnit || 'ITEM';
    if (contact) contact.value = listing.publicContact || '';

    syncListingFormRules();
    setCreateFormFeedback('', null);
    modalCreate?.classList.add('is-open');
  }

  btnOpenCreateHero?.addEventListener('click', openCreateListingModal);
  btnOpenCreateFeed?.addEventListener('click', openCreateListingModal);
  document.getElementById('btn-post-listing-nav')?.addEventListener('click', openCreateListingModal);
  footerPostLink?.addEventListener('click', (e) => {
    e.preventDefault();
    openCreateListingModal();
  });

  btnCloseCreate?.addEventListener('click', () => {
    if (isPublishingListing) return;
    modalCreate?.classList.remove('is-open');
  });

  formCreate?.addEventListener('input', () => { if (!isPublishingListing) pendingPublishKey = null; });

  formCreate?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPublishingListing) return;
    if (!requireAuthentication(() => modalCreate?.classList.add('is-open'), 'Please sign in to finish your listing.')) return;

    const titleEl = document.getElementById('create-title') as HTMLInputElement | null;
    const categoryEl = document.getElementById('create-category') as HTMLSelectElement | null;
    const typeEl = document.getElementById('create-type') as HTMLSelectElement | null;
    const priceEl = document.getElementById('create-price') as HTMLInputElement | null;
    const conditionEl = document.getElementById('create-condition') as HTMLSelectElement | null;
    const descEl = document.getElementById('create-desc') as HTMLTextAreaElement | null;
    const submitBtn = formCreate.querySelector<HTMLButtonElement>('button[type="submit"]');

    const title = (titleEl?.value ?? '').trim();
    const category = categoryEl?.value ?? 'Other';
    const type = (typeEl?.value ?? 'Buy / Sell') as ListingType;
    const price = type === 'Giveaway' || type === 'Swap' ? 0 : Number(priceEl?.value || '0');
    const quantity = Number((document.getElementById('create-quantity') as HTMLInputElement | null)?.value ?? 1);
    const priceUnit = (document.getElementById('create-price-unit') as HTMLSelectElement | null)?.value === 'BUNDLE' ? 'BUNDLE' : 'ITEM';
    const publicContact = (document.getElementById('create-public-contact') as HTMLInputElement | null)?.value.trim() || '';
    if (!Number.isInteger(quantity) || quantity < (editingListingId ? 0 : 1) || quantity > 9999 || !Number.isFinite(price) || price < 0) {
      setCreateFormFeedback('Enter a valid price and whole-number quantity. New listings need at least one item.', 'error'); return;
    }
    const condition = conditionEl?.value ?? 'Good Condition';
    const desc = (descEl?.value ?? '').trim();
    if (type === 'Swap' && !desc) { setCreateFormFeedback('Describe what you would like to swap for.', 'error'); descEl?.focus(); return; }
    if (type === 'Buy / Sell' && !priceEl?.value.trim()) { setCreateFormFeedback('Enter a price for this listing.', 'error'); priceEl?.focus(); return; }

    if (title.length < 3) {
      setCreateFormFeedback('Please enter an item title of at least 3 characters.', 'error');
      return;
    }

    if (!pendingPublishKey) {
      pendingPublishKey = generateIdempotencyKey();
    }

    let typeClass: ListingBadgeClass = 'type-sell';
    if (type === 'Swap') typeClass = 'type-swap';
    if (type === 'Giveaway') typeClass = 'type-free';

    const priceLabel = type === 'Swap' ? 'Swap' : type === 'Giveaway' ? 'Free' : `${price.toLocaleString()} ETB`;

    const defaultImg =
      category === 'Books'
        ? '/images/listings/college-textbooks.jpg'
        : category === 'Accessories'
          ? '/images/listings/citizen-watch.jpg'
          : category === 'Free'
            ? '/images/listings/chocolate-pack.jpg'
            : 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=600&q=80';

    let newListing: Listing = {
      id: 'item-' + Date.now(),
      title,
      category,
      type,
      typeClass,
      price,
      priceLabel,
      condition,
      seller: 'You (Student)',
      dept: 'Verified Student',
      desc,
      img: defaultImg,
      saved: false,
    };

    const isEditing = Boolean(editingListingId);
    const originalSubmitText = submitBtn?.textContent || (isEditing ? 'Save Changes' : 'Publish Listing');
    isPublishingListing = true;
    const formControls = Array.from(formCreate.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input, button, select, textarea'));
    const disabledStates = formControls.map(control => control.disabled);
    formControls.forEach(control => { control.disabled = true; });
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = isEditing ? 'Saving…' : 'Publishing…';
    }
    setCreateFormFeedback('', null);

    try {
      if (!isApiConfigured()) throw new Error('Connect to TradeX to save your listing.');
      const uploaded = await photos.upload((percent, text) => setCreateUploadProgress(percent, text, 'uploading'));
      const images = uploaded.length ? uploaded : [defaultImg];
      newListing = { ...newListing, images, img: images[0], quantity, priceUnit, publicContact };
      if (isEditing && editingListingId) {
        let updatedListing: Listing = {
          ...(marketplaceListings.find((l) => l.id === editingListingId) ?? newListing),
          id: editingListingId,
          title,
          category,
          type,
          typeClass,
          price,
          priceLabel,
          condition,
          desc,
          images, quantity, priceUnit, publicContact,
        };

        if (isApiConfigured()) {
          const updated = await listingsService.updateListing(editingListingId, {
            title,
            category,
            type,
            price,
            condition,
            desc,
            images, quantity, priceUnit, publicContact,
          });
          if (!updated) {
            throw new Error('Could not confirm listing update with the server.');
          }
          updatedListing = updated;
        }

        const existsInFeed = marketplaceListings.some((item) => item.id === updatedListing.id);
        if (existsInFeed) {
          marketplaceListings = marketplaceListings.map((item) =>
            item.id === updatedListing.id ? updatedListing : item
          );
        } else if (!updatedListing.sold && (!updatedListing.status || updatedListing.status === 'ACTIVE')) {
          marketplaceListings.unshift(updatedListing);
        }
        renderListings();
        notifyListeners();

        editingListingId = null;
        formCreate.reset();
        clearCreateImageSelection();
        modalCreate?.classList.remove('is-open');
        showPublishToast(`"${updatedListing.title}" updated!`, 'success');
      } else {
        if (isApiConfigured()) {
          const created = await listingsService.createListing({
            title,
            category,
            type,
            price,
            condition,
            desc,
            images, quantity, priceUnit, publicContact,
            idempotencyKey: pendingPublishKey,
          });
          if (!created) {
            throw new Error('Could not confirm listing publication with the server.');
          }
          newListing = created;
        }

        marketplaceListings = [
          newListing,
          ...marketplaceListings.filter((item) => item.id !== newListing.id),
        ];
        renderListings();
        notifyListeners();

        formCreate.reset();
        clearCreateImageSelection();
        pendingPublishKey = null;
        modalCreate?.classList.remove('is-open');

        showPublishToast(`"${newListing.title}" published to the marketplace!`, 'success');

        if (window.location.hash !== '#marketplace') {
          window.location.hash = '#marketplace';
        }
        const mktSec = document.getElementById('marketplace');
        mktSec?.scrollIntoView({ behavior: 'smooth' });
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to save listing. Please check your sign-in status and try again.';
      setCreateFormFeedback(message, 'error');
      showPublishToast(message, 'error');
    } finally {
      isPublishingListing = false;
      photos.refresh();
      formControls.forEach((control, index) => { control.disabled = disabledStates[index]; });
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalSubmitText;
      }
      syncListingFormRules();
    }
  });

  renderListings();

  const changeListeners: Array<() => void> = [];
  const notifyListeners = () => {
    changeListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Safe guard listener failure
      }
    });
  };

  function addListing(listing: Listing): void {
    marketplaceListings = [listing, ...marketplaceListings.filter(item => item.id !== listing.id)];
    renderListings();
    notifyListeners();
  }

  function deleteListing(id: string): void {
    marketplaceListings = marketplaceListings.filter((item) => item.id !== id);
    renderListings();
    notifyListeners();
  }

  function updateListing(id: string, updates: Partial<Listing>): void {
    marketplaceListings = marketplaceListings.map((item) =>
      item.id === id ? { ...item, ...updates } : item
    );
    renderListings();
    notifyListeners();
  }

  savedListings.subscribe(() => {
    if (!listingsGrid?.isConnected || !savedListings.loaded) return;
    marketplaceListings.forEach(item => { item.saved = savedListings.has(item.id); });
    renderSaveButton();
    notifyListeners();
  });
  void savedListings.refresh();

  if (isApiConfigured()) {
    void adminService
      .fetchBanner()
      .then((banner) => {
        if (!banner) return;
        const badgeTextEl = document.querySelector<HTMLElement>('#badge .badge-text');
        const h1 = document.getElementById('headline-line-1');
        const h2 = document.getElementById('headline-line-2');
        const sub = document.getElementById('subline');
        if (badgeTextEl && banner.badgeText) badgeTextEl.textContent = banner.badgeText;
        if (h1 && banner.headline1) h1.textContent = banner.headline1;
        if (h2 && banner.headline2) h2.textContent = banner.headline2;
        if (sub && banner.subline) sub.textContent = banner.subline;
      })
      .catch(() => {
        // Keep default HTML banner if backend is unreachable.
      });

    let listingSyncVersion = 0;
    const syncListingsFromServer = () => {
      const request = ++listingSyncVersion, userId = authService.getCurrentUser()?.id;
      void listingsService
        .fetchListings()
        .then((remoteListings) => {
          if (remoteListings && request === listingSyncVersion && userId === authService.getCurrentUser()?.id) {
            marketplaceListings = remoteListings.map(item => ({ ...item, saved: savedListings.loaded ? savedListings.has(item.id) : item.saved }));
            if (!modalDetails?.classList.contains('is-open')) selectedListingForChat = marketplaceListings[0];
            renderListings();
            notifyListeners();
          }
        })
        .catch(() => {
          // Keep current state if backend is temporarily unreachable.
        });
    };

    syncListingsFromServer();

    // Real-time WebSocket synchronization for all users (guests & signed-in students)
    chatService.connectWebSocket(getStoredAuthToken() || undefined);
    authService.subscribe(() => {
      const token = getStoredAuthToken();
      if (token) chatService.connectWebSocket(token);
      syncListingsFromServer();
    });

    chatService.onMarketplaceEvent((evt) => {
      if (evt.type === 'listing-created') {
        const created = { ...evt.listing, saved: savedListings.has(evt.listing.id) };
        if (!created.sold && (!created.status || created.status === 'ACTIVE')) {
          marketplaceListings = [
            created,
            ...marketplaceListings.filter((item) => item.id !== created.id),
          ];
          renderListings();
          notifyListeners();
        }
      } else if (evt.type === 'listing-updated') {
        const updated = { ...evt.listing, saved: savedListings.has(evt.listing.id) };
        if (modalDetails?.classList.contains('is-open') && selectedListingForChat?.id === updated.id) {
          selectedListingForChat = updated;
          paintItemDetails(updated);
        }
        if (savedListings.has(updated.id)) void savedListings.refresh();
        if (updated.status === 'REMOVED') {
          marketplaceListings = marketplaceListings.filter((item) => item.id !== updated.id);
        } else if (marketplaceListings.some((item) => item.id === updated.id)) {
          marketplaceListings = marketplaceListings.map((item) =>
            item.id === updated.id ? updated : item
          );
        } else {
          marketplaceListings.unshift(updated);
        }
        renderListings();
        notifyListeners();
      } else if (evt.type === 'listing-deleted') {
        void savedListings.refresh();
        if (modalDetails?.classList.contains('is-open') && selectedListingForChat?.id === evt.id) {
          applyDetailsAvailabilityState({ ...selectedListingForChat, sold: true, status: 'REMOVED' });
        }
        marketplaceListings = marketplaceListings.filter((item) => item.id !== evt.id);
        renderListings();
        notifyListeners();
      } else if (evt.type === 'banner-updated') {
        const badgeTextEl = document.querySelector<HTMLElement>('#badge .badge-text');
        const h1 = document.getElementById('headline-line-1');
        const h2 = document.getElementById('headline-line-2');
        const sub = document.getElementById('subline');
        if (badgeTextEl && evt.banner.badgeText) badgeTextEl.textContent = evt.banner.badgeText;
        if (h1 && evt.banner.headline1) h1.textContent = evt.banner.headline1;
        if (h2 && evt.banner.headline2) h2.textContent = evt.banner.headline2;
        if (sub && evt.banner.subline) sub.textContent = evt.banner.subline;
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          syncListingsFromServer();
        }
      });
    }
  }

  return {
    openItemDetails,
    openCreateListingModal,
    openEditListingModal,
    getListings: () => marketplaceListings,
    getSelectedListing: () => selectedListingForChat,
    addListing,
    deleteListing,
    updateListing,
    subscribe: (fn: () => void) => {
      changeListeners.push(fn);
      return () => {
        const idx = changeListeners.indexOf(fn);
        if (idx !== -1) changeListeners.splice(idx, 1);
      };
    },
  };
}
