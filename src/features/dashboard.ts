import { savedListings } from '../state/savedListings';
import { requireAuthentication } from '../utils/authNavigation';
import { isApiConfigured } from '../config/env';
import { authService, dashboardService, listingsService } from '../services/api';
import type { AuthUser, Listing, ListingAvailabilityStatus } from '../types/marketplace';
import { escapeHtml } from '../utils/html';
import { showConfirmDialog, showPromptDialog, showToast } from '../utils/feedback';
import {
  getNotificationSoundPreferences,
  getNotificationSoundVolume,
  setNotificationSoundPreference,
  setNotificationSoundVolume,
  type NotificationSoundCategory,
} from '../utils/sound';
import { closeNavbarOverlays } from './navbar';

interface DashboardOptions {
  openCreateListingModal: () => void;
  openEditListingModal?: (listing: Listing) => void;
  openInboxModal: () => void;
  getListings?: () => Listing[];
  openItemDetails?: (id: string) => void;
  addListing?: (listing: Listing) => void;
  updateListing?: (id: string, updates: Partial<Listing>) => void;
  deleteListing?: (id: string) => void;
  subscribeListings?: (fn: () => void) => () => void;
}

export function initDashboard(options: DashboardOptions): void {
  const btnToggleDash = document.getElementById('btn-toggle-dash');
  const dashContainer = document.getElementById('dashboard-view-container');
  const dashBtnPost = document.getElementById('dash-btn-post');
  const dashOpenMessages = document.getElementById('dash-open-messages');
  const dashNavProfile = document.getElementById('dash-nav-profile');
  const dashNavListings = document.getElementById('dash-nav-listings');
  const dashNavSaved = document.getElementById('dash-nav-saved');
  const dashNavFeed = document.getElementById('dash-nav-feed');
  const dashSectionHeading = document.getElementById('dash-section-heading');
  const dashProfileWrap = document.getElementById('dash-profile-wrap');
  const dashListingsWrap = document.getElementById('dash-listings-wrap');
  const dashListingsTbody = document.getElementById('dash-listings-tbody');
  const dashSavedWrap = document.getElementById('dash-saved-wrap');
  const dashGotoListings = document.getElementById('dash-goto-listings');
  const dashGotoMessages = document.getElementById('dash-goto-messages');
  const dashEditProfile = document.getElementById('dash-edit-profile');
  const editProfileModal = document.getElementById('modal-edit-profile');
  const editProfileForm = document.getElementById('edit-profile-form') as HTMLFormElement | null;
  const editProfileName = document.getElementById('edit-profile-name') as HTMLInputElement | null;
  const editProfileDepartment = document.getElementById('edit-profile-department') as HTMLInputElement | null;
  const editProfileStatus = document.getElementById('edit-profile-status');
  const editProfileSave = document.getElementById('edit-profile-save') as HTMLButtonElement | null;
  const dashWelcomeSubtitle = document.getElementById('dash-welcome-subtitle');
  const dashAccountAvatar = document.getElementById('dash-account-avatar');
  const dashAccountName = document.getElementById('dash-account-name');
  const dashAccountEmail = document.getElementById('dash-account-email');
  const dashNavMessagesLabel = document.getElementById('dash-nav-messages-label');
  const dashNavListingsLabel = document.getElementById('dash-nav-listings-label');
  const dashNavSavedLabel = document.getElementById('dash-nav-saved-label');
  const btnProfileNav = document.getElementById('btn-profile-nav');
  const notificationPreferenceStatus = document.getElementById('dash-notification-preferences-status');
  const notificationVolume = document.getElementById('dash-notify-volume') as HTMLInputElement | null;
  const notificationVolumeValue = document.getElementById('dash-notify-volume-value');
  const notificationToggles: Array<[NotificationSoundCategory, HTMLInputElement | null]> = [
    ['messages', document.getElementById('dash-notify-messages') as HTMLInputElement | null],
    ['listings', document.getElementById('dash-notify-listings') as HTMLInputElement | null],
    ['account', document.getElementById('dash-notify-account') as HTMLInputElement | null],
  ];

  function renderNotificationPreferences(): void {
    const preferences = getNotificationSoundPreferences();
    notificationToggles.forEach(([category, input]) => {
      if (input) input.checked = preferences[category];
    });
    const percent = Math.round(getNotificationSoundVolume() * 100);
    if (notificationVolume) notificationVolume.value = String(percent);
    if (notificationVolumeValue) notificationVolumeValue.textContent = `${percent}%`;
  }

  renderNotificationPreferences();
  notificationToggles.forEach(([category, input]) => {
    input?.addEventListener('change', () => {
      setNotificationSoundPreference(category, input.checked);
      if (notificationPreferenceStatus) notificationPreferenceStatus.textContent = 'Saved on this device';
    });
  });
  notificationVolume?.addEventListener('input', () => {
    const percent = Number(notificationVolume.value);
    setNotificationSoundVolume(percent / 100);
    if (notificationVolumeValue) notificationVolumeValue.textContent = `${percent}%`;
    if (notificationPreferenceStatus) notificationPreferenceStatus.textContent = 'Saved on this device';
  });

  let myListingsCache: Listing[] = [];
  let dashboardRefreshVersion = 0;
  let lastCounts = { active: 0, saved: 0, unread: 0 };

  function getLocalMyListings(user: AuthUser | null): Listing[] {
    if (!user) return [];
    const firstName = user.fullName.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    return (options.getListings?.() ?? []).filter((item) => {
      const seller = item.seller.trim().toLowerCase();
      return (
        seller === user.fullName.trim().toLowerCase() ||
        (firstName.length >= 2 && seller.startsWith(`${firstName} `))
      );
    });
  }

  function showDashboardToast(message: string, variant: 'success' | 'error'): void {
    showToast(message, variant);
  }

  function getPrimaryUnavailableStatus(item: Listing): ListingAvailabilityStatus {
    if (item.type === 'Swap') return 'SWAPPED';
    if (item.type === 'Giveaway') return 'GIVEN_AWAY';
    return 'SOLD';
  }

  function getStatusMeta(item: Listing): { code: ListingAvailabilityStatus; label: string; style: string } {
    const code: ListingAvailabilityStatus =
      item.status || (item.sold ? getPrimaryUnavailableStatus(item) : 'ACTIVE');
    switch (code) {
      case 'SOLD':
        return { code, label: 'SOLD', style: 'background: #fee2e2; color: #b91c1c;' };
      case 'SWAPPED':
        return { code, label: 'SWAPPED', style: 'background: #fef3c7; color: #b45309;' };
      case 'GIVEN_AWAY':
        return { code, label: 'GIVEN AWAY', style: 'background: #e0f2fe; color: #0369a1;' };
      default:
        return {
          code: 'ACTIVE',
          label: item.type === 'Swap' ? 'Swap Available' : item.type === 'Giveaway' ? 'Free Available' : 'Available',
          style: 'background: #d1fae5; color: #065f46;',
        };
    }
  }

  function syncListingAvailabilityWithMarketplace(updatedItem: Listing): void {
    if (updatedItem.status === 'REMOVED') {
      options.deleteListing?.(updatedItem.id);
      return;
    }
    const isAvailable = !updatedItem.sold && (!updatedItem.status || updatedItem.status === 'ACTIVE');
    const normalizedItem: Listing = {
      ...updatedItem,
      sold: !isAvailable,
      status: updatedItem.status ?? (isAvailable ? 'ACTIVE' : 'SOLD'),
    };
    const existsInFeed = (options.getListings?.() ?? []).some((l) => l.id === updatedItem.id);
    if (existsInFeed) {
      options.updateListing?.(updatedItem.id, normalizedItem);
    } else {
      options.addListing?.(normalizedItem);
    }
  }

  function renderMyListingsTable(listings: Listing[]): void {
    myListingsCache = listings;
    if (!dashListingsTbody) return;

    if (listings.length === 0) {
      dashListingsTbody.innerHTML = `
        <tr>
          <td colspan="5" style="padding: 36px 20px; text-align: center; color: var(--brand-muted);">
            <div style="margin-bottom: 12px;">You have not posted any campus listings yet.</div>
            <button type="button" class="btn-primary-cta" id="dash-empty-post-btn" style="height: 38px; font-size: 13.5px; margin: 0 auto;">Post a listing</button>
          </td>
        </tr>
      `;
      document.getElementById('dash-empty-post-btn')?.addEventListener('click', () => {
        options.openCreateListingModal();
      });
      return;
    }

    dashListingsTbody.innerHTML = listings
      .map((item) => {
        const meta = getStatusMeta(item);
        const targetUnavailable = getPrimaryUnavailableStatus(item);
        const quickLabel =
          meta.code === 'ACTIVE'
            ? targetUnavailable === 'SWAPPED'
              ? 'Mark Swapped'
              : targetUnavailable === 'GIVEN_AWAY'
                ? 'Mark Given Away'
                : 'Mark Sold'
            : 'Reactivate';
        const quickTargetStatus = meta.code === 'ACTIVE' ? targetUnavailable : 'ACTIVE';
        return `
          <tr data-listing-id="${escapeHtml(item.id)}" style="border-bottom: 1px solid var(--brand-border);">
            <td style="padding: 16px 20px; font-weight: 500; color: var(--brand-ink);">${escapeHtml(item.title)}</td>
            <td style="padding: 16px 20px; color: var(--brand-muted);">${escapeHtml(item.category)}</td>
            <td style="padding: 16px 20px; font-weight: 600; font-family: var(--font-sans); font-variant-numeric: tabular-nums; color: var(--brand-ink);">${escapeHtml(item.priceLabel)}<br /><small>${item.quantity ?? 1} available · ${item.priceUnit === 'BUNDLE' ? 'bundle' : 'each'}</small></td>
            <td style="padding: 16px 20px;"><span class="dash-status-pill" style="${meta.style} padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap;">${meta.label}</span></td>
            <td style="padding: 16px 20px;">
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" class="dash-quick-status-btn" data-id="${escapeHtml(item.id)}" data-target-status="${quickTargetStatus}" style="height: 32px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--brand-border); background: #fff; color: #0f172a; font-size: 12.5px; font-weight: 600; cursor: pointer;">${quickLabel}</button>
                <select class="dash-status-select" data-id="${escapeHtml(item.id)}" aria-label="Availability status for ${escapeHtml(item.title)}" style="height: 32px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--brand-border); background: #fff; font-size: 12.5px; color: var(--brand-ink); cursor: pointer;">
                  <option value="ACTIVE" ${meta.code === 'ACTIVE' ? 'selected' : ''}>Available</option>
                  <option value="SOLD" ${meta.code === 'SOLD' ? 'selected' : ''}>SOLD</option>
                  <option value="SWAPPED" ${meta.code === 'SWAPPED' ? 'selected' : ''}>SWAPPED</option>
                  <option value="GIVEN_AWAY" ${meta.code === 'GIVEN_AWAY' ? 'selected' : ''}>GIVEN AWAY</option>
                </select>
                <button type="button" class="dash-edit-btn" data-id="${escapeHtml(item.id)}" style="height: 32px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--brand-border); background: #fff; color: var(--emerald-700); font-size: 12.5px; font-weight: 600; cursor: pointer;">Edit</button>
                <button type="button" class="dash-delete-btn" data-id="${escapeHtml(item.id)}" style="height: 32px; padding: 0 10px; border-radius: 6px; border: 1px solid #fecaca; background: #fff; color: #b91c1c; font-size: 12.5px; font-weight: 600; cursor: pointer;">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    async function applyDashboardStatusChange(id: string, nextStatus: ListingAvailabilityStatus): Promise<void> {
      if (!requireAuthentication(() => openDashboard('listings'))) return;
      const item = myListingsCache.find((l) => l.id === id);
      if (!item) return;
      let quantity: number | undefined;
      if (nextStatus === 'ACTIVE' && item.quantity === 0) {
        const value = await showPromptDialog({ title: 'Restock listing', message: 'How many items are now available? Enter a whole number from 1 to 9999.', confirmLabel: 'Restock' });
        if (value === null) { renderMyListingsTable(myListingsCache); return; }
        quantity = Number(value.trim());
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new Error('Enter a quantity from 1 to 9999.');
      }
      let updatedItem: Listing = {
        ...item,
        status: nextStatus,
        sold: nextStatus !== 'ACTIVE',
      };
      if (isApiConfigured()) {
        const res = await listingsService.updateListing(id, { status: nextStatus, ...(quantity !== undefined ? { quantity } : {}) });
        if (res) updatedItem = res;
      }
      myListingsCache = myListingsCache.map((l) => (l.id === id ? updatedItem : l));
      syncListingAvailabilityWithMarketplace(updatedItem);
      renderMyListingsTable(myListingsCache);
      const activeCount = myListingsCache.filter((l) => !l.sold && (!l.status || l.status === 'ACTIVE')).length;
      const savedCount = (options.getListings?.() ?? []).filter((l) => l.saved).length;
      updateCounts(activeCount, savedCount, 0);
      const statusLabel = getStatusMeta(updatedItem).label;
      showDashboardToast(`"${updatedItem.title}" marked as ${statusLabel}.`, 'success');
    }

    dashListingsTbody.querySelectorAll<HTMLButtonElement>('.dash-quick-status-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const nextStatus = btn.getAttribute('data-target-status') as ListingAvailabilityStatus | null;
        if (!id || !nextStatus) return;
        btn.disabled = true;
        try {
          await applyDashboardStatusChange(id, nextStatus);
        } catch (err) {
          showDashboardToast(
            err instanceof Error ? err.message : 'Could not update listing status.',
            'error'
          );
          btn.disabled = false;
        }
      });
    });

    dashListingsTbody.querySelectorAll<HTMLSelectElement>('.dash-status-select').forEach((select) => {
      select.addEventListener('change', async () => {
        const id = select.getAttribute('data-id');
        const nextStatus = select.value as ListingAvailabilityStatus;
        const item = myListingsCache.find((l) => l.id === id);
        if (!id || !item) return;
        if (!requireAuthentication(() => openDashboard('listings'))) return;

        const prevStatus = item.status || (item.sold ? getPrimaryUnavailableStatus(item) : 'ACTIVE');
        select.disabled = true;
        try {
          await applyDashboardStatusChange(id, nextStatus);
        } catch (err) {
          select.value = prevStatus;
          showDashboardToast(
            err instanceof Error ? err.message : 'Could not update listing status.',
            'error'
          );
        } finally {
          select.disabled = false;
        }
      });
    });

    dashListingsTbody.querySelectorAll<HTMLButtonElement>('.dash-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const item = myListingsCache.find((l) => l.id === id);
        if (!item) return;
        if (options.openEditListingModal) {
          options.openEditListingModal(item);
        } else {
          const titleInput = document.getElementById('create-title') as HTMLInputElement | null;
          const categorySelect = document.getElementById('create-category') as HTMLSelectElement | null;
          const priceInput = document.getElementById('create-price') as HTMLInputElement | null;
          if (titleInput) titleInput.value = item.title;
          if (categorySelect) categorySelect.value = item.category;
          if (priceInput) priceInput.value = String(item.price ?? 0);
          options.openCreateListingModal();
        }
      });
    });

    dashListingsTbody.querySelectorAll<HTMLButtonElement>('.dash-delete-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const item = myListingsCache.find((l) => l.id === id);
        if (!id || !item) return;
        if (!requireAuthentication(() => openDashboard('listings'))) return;

        const confirmed = await showConfirmDialog({
          title: 'Delete Listing',
          message: `Delete "${item.title}" permanently? Students will no longer see it.`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!confirmed) {
          return;
        }

        const originalText = btn.textContent || 'Delete';
        btn.disabled = true;
        btn.textContent = 'Deleting…';
        try {
          if (isApiConfigured()) {
            await listingsService.deleteListing(id);
          }
          myListingsCache = myListingsCache.filter((l) => l.id !== id);
          options.deleteListing?.(id);
          renderMyListingsTable(myListingsCache);
          const activeCount = myListingsCache.filter((l) => !l.sold && (!l.status || l.status === 'ACTIVE')).length;
          const savedCount = (options.getListings?.() ?? []).filter((l) => l.saved).length;
          updateCounts(activeCount, savedCount, 0);
          showDashboardToast(`"${item.title}" deleted from marketplace.`, 'success');
        } catch (err) {
          btn.disabled = false;
          btn.textContent = originalText;
          showDashboardToast(
            err instanceof Error ? err.message : 'Failed to delete listing.',
            'error'
          );
        }
      });
    });
  }

  function updateCounts(activeCount: number, savedCount: number, unreadCount: number): void {
    if (isApiConfigured() && savedListings.loaded) savedCount = savedListings.items.length;
    lastCounts = { active: activeCount, saved: savedCount, unread: unreadCount };
    if (dashNavMessagesLabel) {
      dashNavMessagesLabel.textContent = unreadCount > 0 ? `Messages (${unreadCount})` : 'Messages';
    }
    if (dashNavListingsLabel) {
      dashNavListingsLabel.textContent = `My Listings (${activeCount})`;
    }
    if (dashNavSavedLabel) {
      dashNavSavedLabel.textContent = `Saved Items (${savedCount})`;
    }
    const statNums = dashContainer?.querySelectorAll<HTMLElement>('.dash-stat-num');
    if (statNums?.[0]) statNums[0].textContent = String(activeCount);
    if (statNums?.[1]) statNums[1].textContent = String(savedCount);
    if (statNums?.[2]) statNums[2].textContent = String(unreadCount);
  }

  function renderProfileUser(user: AuthUser | null): void {
    const localListings = getLocalMyListings(user);
    const localSavedCount = (options.getListings?.() ?? []).filter((item) => item.saved).length;
    renderMyListingsTable(localListings);
    updateCounts(localListings.length, localSavedCount, 0);

    if (!user) {
      if (dashWelcomeSubtitle) dashWelcomeSubtitle.textContent = 'Sign in to manage your campus listings and verification status';
      if (dashAccountAvatar) dashAccountAvatar.textContent = '?';
      if (dashAccountName) dashAccountName.textContent = 'Guest Student';
      if (dashAccountEmail) dashAccountEmail.textContent = 'Sign in to sync your campus account';
      return;
    }

    const firstName = user.fullName.trim().split(/\s+/)[0] || user.fullName;
    const initial = user.fullName.trim().charAt(0).toUpperCase() || 'U';
    if (dashWelcomeSubtitle) {
      dashWelcomeSubtitle.textContent = `Signed in as ${firstName}. Manage your profile and campus marketplace activity.`;
    }
    if (dashAccountAvatar) dashAccountAvatar.textContent = initial;
    if (dashAccountName) dashAccountName.textContent = user.fullName;
    if (dashAccountEmail) {
      dashAccountEmail.textContent = [user.email, user.department].filter(Boolean).join(' · ');
    }
  }

  authService.subscribe(user => {
    dashboardRefreshVersion++;
    renderProfileUser(user);
    if (!user) {
      if (dashSavedWrap) dashSavedWrap.replaceChildren();
      myListingsCache = [];
      renderMyListingsTable([]);
      updateCounts(0, 0, 0);
    }
  });
  renderProfileUser(authService.getCurrentUser());

  function closeEditProfile(): void {
    editProfileModal?.classList.remove('is-open');
    editProfileModal?.setAttribute('aria-hidden', 'true');
  }

  function openEditProfile(): void {
    const user = authService.getCurrentUser();
    if (!user) {
      requireAuthentication(() => openEditProfile(), 'Please sign in to edit your profile.');
      return;
    }
    if (editProfileName) editProfileName.value = user.fullName;
    if (editProfileDepartment) editProfileDepartment.value = user.department || '';
    if (editProfileStatus) editProfileStatus.textContent = '';
    editProfileModal?.classList.add('is-open');
    editProfileModal?.setAttribute('aria-hidden', 'false');
    window.setTimeout(() => editProfileName?.focus(), 0);
  }

  dashEditProfile?.addEventListener('click', openEditProfile);
  document.getElementById('edit-profile-close')?.addEventListener('click', closeEditProfile);
  document.getElementById('edit-profile-cancel')?.addEventListener('click', closeEditProfile);
  editProfileModal?.addEventListener('click', (event) => {
    if (event.target === editProfileModal) closeEditProfile();
  });
  editProfileForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fullName = editProfileName?.value.trim() || '';
    const department = editProfileDepartment?.value.trim() || '';
    if (fullName.length < 2) {
      if (editProfileStatus) {
        editProfileStatus.textContent = 'Enter your full name.';
        editProfileStatus.style.color = 'var(--error, #dc2626)';
      }
      editProfileName?.focus();
      return;
    }
    if (editProfileSave) editProfileSave.disabled = true;
    if (editProfileStatus) {
      editProfileStatus.textContent = 'Saving…';
      editProfileStatus.style.color = 'var(--brand-muted)';
    }
    try {
      await authService.updateProfile({ fullName, department });
      if (editProfileStatus) {
        editProfileStatus.textContent = 'Profile updated.';
        editProfileStatus.style.color = 'var(--emerald-700)';
      }
      window.setTimeout(closeEditProfile, 500);
    } catch {
      if (editProfileStatus) {
        editProfileStatus.textContent = 'Could not save your profile. Please try again.';
        editProfileStatus.style.color = 'var(--error, #dc2626)';
      }
    } finally {
      if (editProfileSave) editProfileSave.disabled = false;
    }
  });

  options.subscribeListings?.(() => {
    if (dashContainer?.classList.contains('is-active') && isApiConfigured()) {
      const userId = authService.getCurrentUser()?.id, version = dashboardRefreshVersion;
      void dashboardService.fetchMyListings().then((apiListings) => {
        if (userId !== authService.getCurrentUser()?.id || version !== dashboardRefreshVersion) return;
        if (apiListings) renderMyListingsTable(apiListings);
      }).catch(() => {});
    }
  });

  function setActiveTab(tab: 'profile' | 'listings' | 'saved'): void {
    const sidebarMap = {
      profile: dashNavProfile,
      listings: dashNavListings,
      saved: dashNavSaved,
    };
    dashContainer?.querySelectorAll('.dash-nav-item').forEach((el) => el.classList.remove('is-active'));
    sidebarMap[tab]?.classList.add('is-active');

    dashContainer?.querySelectorAll<HTMLButtonElement>('.dash-mobile-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-dash-tab') === tab);
    });
  }

  function showProfileView(): void {
    setActiveTab('profile');
    if (dashSectionHeading) dashSectionHeading.style.display = 'none';
    if (dashProfileWrap) dashProfileWrap.style.display = 'block';
    if (dashListingsWrap) dashListingsWrap.style.display = 'none';
    if (dashSavedWrap) dashSavedWrap.style.display = 'none';

    // Pre-fill Telegram field from stored user
    const telegramInput = document.getElementById('dash-telegram-input') as HTMLInputElement | null;
    const telegramStatus = document.getElementById('dash-telegram-status');
    const currentUser = authService.getCurrentUser();
    if (telegramInput && currentUser?.telegramUsername) {
      telegramInput.value = currentUser.telegramUsername;
    }
    if (telegramStatus) telegramStatus.textContent = '';
  }

  function showListingsView(): void {
    setActiveTab('listings');
    if (dashProfileWrap) dashProfileWrap.style.display = 'none';
    if (dashSectionHeading) {
      dashSectionHeading.style.display = 'block';
      dashSectionHeading.textContent = 'My Active Campus Listings';
    }
    if (dashListingsWrap) dashListingsWrap.style.display = 'block';
    if (dashSavedWrap) dashSavedWrap.style.display = 'none';
  }

  function showSavedItemsView(): void {
    setActiveTab('saved');
    if (dashProfileWrap) dashProfileWrap.style.display = 'none';
    if (dashSectionHeading) {
      dashSectionHeading.style.display = 'block';
      dashSectionHeading.textContent = 'Saved Campus Items';
    }
    if (dashListingsWrap) dashListingsWrap.style.display = 'none';
    if (!dashSavedWrap) return;

    dashSavedWrap.style.display = 'block';
    renderSavedItems();
    if (isApiConfigured()) void savedListings.refresh();
  }

  function renderSavedItems(): void {
    if (!dashSavedWrap) return;
    const saved = isApiConfigured() ? savedListings.items : (options.getListings?.() ?? []).filter(item => item.saved);
    if (isApiConfigured() && !savedListings.loaded && authService.isAuthenticated()) {
      dashSavedWrap.innerHTML = '<p role="status">Loading saved items…</p>';
      return;
    }

    if (saved.length === 0) {
      dashSavedWrap.innerHTML = `
        <div style="text-align: center; padding: 40px 24px; background: #ffffff; border: 1px dashed var(--brand-border); border-radius: 12px;">
          <p style="font-size: 14px; color: var(--brand-muted); margin-bottom: 16px;">No saved items yet. Save listings from the marketplace to keep track of them here.</p>
          <button type="button" class="btn-primary-cta" id="dash-browse-from-saved" style="height: 40px; font-size: 14px; margin: 0 auto;">Browse marketplace</button>
        </div>
      `;
      document.getElementById('dash-browse-from-saved')?.addEventListener('click', () => {
        closeDashboard();
        document.getElementById('marketplace')?.scrollIntoView({ behavior: 'smooth' });
      });
      return;
    }

    dashSavedWrap.innerHTML = `
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px;">
        ${saved
          .map(
            (item) => `
          <div style="background: #ffffff; border: 1px solid var(--brand-border); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 8px;">
            <div style="font-weight: 500; color: var(--brand-ink); font-size: 15px;">${escapeHtml(item.title)}</div>
            <div style="font-size: 13px; color: var(--emerald-700); font-weight: 600;">${escapeHtml(item.priceLabel)}</div>
            <button type="button" class="btn-view-listing dash-remove-saved-btn" data-id="${escapeHtml(item.id)}">Remove saved item</button>
            <button type="button" class="btn-view-listing dash-view-saved-btn" data-id="${escapeHtml(item.id)}" style="margin-top: auto; width: 100%;">View item</button>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    dashSavedWrap.querySelectorAll<HTMLButtonElement>('.dash-remove-saved-btn').forEach(button => {
      button.addEventListener('click', () => {
        const item = saved.find(entry => entry.id === button.dataset.id);
        if (!item) return;
        if (!requireAuthentication(showSavedItemsView)) return;
        void savedListings.set(item, false).catch(() => showToast('Could not remove the saved item. Please try again.', 'error'));
      });
    });

    dashSavedWrap.querySelectorAll<HTMLButtonElement>('.dash-view-saved-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (id) options.openItemDetails?.(id);
      });
    });
  }

  const btnMyListingsNav = document.getElementById('btn-my-listings-nav');

  function closeDashboard(): void {
    dashContainer?.classList.remove('is-active');
    btnProfileNav?.classList.remove('is-active');
    btnMyListingsNav?.classList.remove('is-active');
  }

  function openDashboard(initialView: 'profile' | 'listings' = 'profile'): void {
    if (!requireAuthentication(() => openDashboard(initialView))) return;
    if (!dashContainer) return;
    closeNavbarOverlays();
    dashContainer.classList.add('is-active');
    document.querySelectorAll('#nav-links .nav-item').forEach((el) => el.classList.remove('is-active'));
    if (initialView === 'listings') {
      btnMyListingsNav?.classList.add('is-active');
    } else {
      btnProfileNav?.classList.add('is-active');
    }
    renderProfileUser(authService.getCurrentUser());
    if (initialView === 'listings') {
      showListingsView();
    } else {
      showProfileView();
    }
    refreshDashboardData();
  }

  function refreshDashboardData(): void {
    if (!authService.isAuthenticated()) return;
    if (isApiConfigured()) {
      void savedListings.refresh();
      const version = ++dashboardRefreshVersion, userId = authService.getCurrentUser()?.id;
      void Promise.all([dashboardService.fetchSummary(), dashboardService.fetchMyListings()])
        .then(([summary, apiListings]) => {
          if (version !== dashboardRefreshVersion || userId !== authService.getCurrentUser()?.id) return;
          if (apiListings) {
            renderMyListingsTable(apiListings);
          }
          if (summary) {
            updateCounts(
              summary.activeListingsCount,
              summary.savedItemsCount,
              summary.unreadChatsCount
            );
          }
        })
        .catch(() => {
          // Keep locally derived values when backend summary endpoint is unavailable.
        });
    }
  }

  savedListings.subscribe(() => {
    if (!dashContainer?.isConnected) return;
    updateCounts(lastCounts.active, lastCounts.saved, lastCounts.unread);
    if (dashNavSaved?.classList.contains('is-active')) renderSavedItems();
  });

  dashContainer?.addEventListener('tradex:resume', refreshDashboardData);

  btnToggleDash?.addEventListener('click', () => openDashboard('profile'));
  btnProfileNav?.addEventListener('click', () => openDashboard('profile'));
  document.getElementById('user-menu-profile')?.addEventListener('click', () => openDashboard('profile'));
  const openListingsFromNav = (event?: Event): void => {
    event?.preventDefault();
    event?.stopPropagation();
    openDashboard('listings');
  };
  btnMyListingsNav?.addEventListener('click', openListingsFromNav);
  document.getElementById('user-menu-my-listings')?.addEventListener('click', openListingsFromNav);
  document.getElementById('mobile-btn-my-listings')?.addEventListener('click', openListingsFromNav);

  // Telegram username save handler
  document.getElementById('dash-telegram-save')?.addEventListener('click', async () => {
    const input = document.getElementById('dash-telegram-input') as HTMLInputElement | null;
    const statusEl = document.getElementById('dash-telegram-status');
    const saveBtn = document.getElementById('dash-telegram-save') as HTMLButtonElement | null;
    if (!input) return;

    const value = input.value.replace(/^@/, '').trim();

    if (!value) {
      if (statusEl) { statusEl.textContent = 'Enter a Telegram username.'; statusEl.style.color = 'var(--error, #dc2626)'; }
      return;
    }
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(value)) {
      if (statusEl) { statusEl.textContent = 'Must be 5–32 characters: letters, numbers, or underscores only.'; statusEl.style.color = 'var(--error, #dc2626)'; }
      return;
    }

    if (saveBtn) saveBtn.disabled = true;
    if (statusEl) { statusEl.textContent = 'Saving…'; statusEl.style.color = 'var(--brand-muted)'; }

    try {
      await authService.updateProfile({ telegramUsername: value });
      if (statusEl) { statusEl.textContent = `Saved! Buyers can now reach you at @${value} on Telegram.`; statusEl.style.color = 'var(--emerald-700)'; }
    } catch {
      if (statusEl) { statusEl.textContent = 'Could not save. Please try again.'; statusEl.style.color = 'var(--error, #dc2626)'; }
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  document.querySelectorAll('#nav-links a.nav-item').forEach((link) => {
    link.addEventListener('click', () => {
      closeDashboard();
    });
  });

  ['nav-logo', 'dash-logo-home'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => {
      closeDashboard();
      document.querySelector('#nav-links a[href="#stage"]')?.classList.add('is-active');
    });
  });

  ['btn-exit-dash', 'btn-exit-dash-mobile', 'btn-exit-dash-top'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn && dashContainer) {
      btn.addEventListener('click', closeDashboard);
    }
  });

  dashNavProfile?.addEventListener('click', (e) => {
    e.preventDefault();
    showProfileView();
  });

  dashNavListings?.addEventListener('click', (e) => {
    e.preventDefault();
    showListingsView();
  });

  dashNavSaved?.addEventListener('click', (e) => {
    e.preventDefault();
    showSavedItemsView();
  });

  dashNavFeed?.addEventListener('click', (e) => {
    e.preventDefault();
    closeDashboard();
    document.getElementById('marketplace')?.scrollIntoView({ behavior: 'smooth' });
  });

  dashContainer?.querySelectorAll<HTMLButtonElement>('.dash-mobile-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-dash-tab');
      if (tab === 'profile') showProfileView();
      else if (tab === 'listings') showListingsView();
      else if (tab === 'saved') showSavedItemsView();
      else if (tab === 'messages') options.openInboxModal();
    });
  });

  dashGotoListings?.addEventListener('click', showListingsView);
  dashGotoMessages?.addEventListener('click', () => options.openInboxModal());

  dashBtnPost?.addEventListener('click', () => {
    options.openCreateListingModal();
  });

  dashOpenMessages?.addEventListener('click', (e) => {
    e.preventDefault();
    options.openInboxModal();
  });
}
