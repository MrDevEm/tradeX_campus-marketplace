import { isApiConfigured } from '../config/env';
import { authService, dashboardService } from '../services/api';
import type { AuthUser, Listing } from '../types/marketplace';
import { escapeHtml } from '../utils/html';

interface DashboardOptions {
  openCreateListingModal: () => void;
  openInboxModal: () => void;
  getListings?: () => Listing[];
  openItemDetails?: (id: string) => void;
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
  const dashWelcomeSubtitle = document.getElementById('dash-welcome-subtitle');
  const dashAccountAvatar = document.getElementById('dash-account-avatar');
  const dashAccountName = document.getElementById('dash-account-name');
  const dashAccountEmail = document.getElementById('dash-account-email');
  const dashVerifiedBadge = document.getElementById('dash-verified-badge');
  const dashNavMessagesLabel = document.getElementById('dash-nav-messages-label');
  const dashNavListingsLabel = document.getElementById('dash-nav-listings-label');
  const dashNavSavedLabel = document.getElementById('dash-nav-saved-label');
  const btnProfileNav = document.getElementById('btn-profile-nav');

  let myListingsCache: Listing[] = [];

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
        const statusLabel = item.sold ? 'Sold' : item.type === 'Swap' ? 'Swap' : 'Available';
        const statusStyle = item.sold
          ? 'background: #fee2e2; color: #b91c1c;'
          : item.type === 'Swap'
            ? 'background: #fef3c7; color: #b45309;'
            : 'background: #efede6; color: var(--emerald-700);';
        return `
          <tr style="border-bottom: 1px solid var(--brand-border);">
            <td style="padding: 16px 20px; font-weight: 500; color: var(--brand-ink);">${escapeHtml(item.title)}</td>
            <td style="padding: 16px 20px; color: var(--brand-muted);">${escapeHtml(item.category)}</td>
            <td style="padding: 16px 20px; font-weight: 600; font-family: var(--font-sans); font-variant-numeric: tabular-nums; color: var(--brand-ink);">${escapeHtml(item.priceLabel)}</td>
            <td style="padding: 16px 20px;"><span class="dash-status-pill" style="${statusStyle} padding: 4px 8px; border-radius: 6px; font-size: 12px; font-weight: 500;">${statusLabel}</span></td>
            <td style="padding: 16px 20px;"><button type="button" class="dash-edit-btn" data-id="${escapeHtml(item.id)}" style="border: none; background: none; color: var(--emerald-700); font-weight: 500; cursor: pointer;">Edit</button></td>
          </tr>
        `;
      })
      .join('');

    dashListingsTbody.querySelectorAll<HTMLButtonElement>('.dash-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        const item = myListingsCache.find((l) => l.id === id);
        if (item) {
          const titleInput = document.getElementById('create-title') as HTMLInputElement | null;
          const categorySelect = document.getElementById('create-category') as HTMLSelectElement | null;
          const priceInput = document.getElementById('create-price') as HTMLInputElement | null;
          if (titleInput) titleInput.value = item.title;
          if (categorySelect) categorySelect.value = item.category;
          if (priceInput) priceInput.value = String(item.price ?? 0);
        }
        options.openCreateListingModal();
      });
    });
  }

  function updateCounts(activeCount: number, savedCount: number, unreadCount: number, trustScore: string): void {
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
    if (statNums?.[3]) statNums[3].textContent = trustScore;
  }

  function renderProfileUser(user: AuthUser | null): void {
    const localListings = getLocalMyListings(user);
    const localSavedCount = (options.getListings?.() ?? []).filter((item) => item.saved).length;
    const defaultTrust = user?.status === 'APPROVED' ? '100%' : 'Pending';
    renderMyListingsTable(localListings);
    updateCounts(localListings.length, localSavedCount, 0, user ? defaultTrust : '--');

    if (!user) {
      if (dashWelcomeSubtitle) dashWelcomeSubtitle.textContent = 'Sign in to manage your campus listings and verification status';
      if (dashAccountAvatar) dashAccountAvatar.textContent = '?';
      if (dashAccountName) dashAccountName.textContent = 'Guest Student';
      if (dashAccountEmail) dashAccountEmail.textContent = 'Sign in with your university email to sync your account';
      if (dashVerifiedBadge) {
        dashVerifiedBadge.textContent = 'Not signed in';
        dashVerifiedBadge.style.background = '#efede6';
        dashVerifiedBadge.style.color = '#5d756c';
      }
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
    if (dashVerifiedBadge) {
      if (user.status === 'APPROVED') {
        dashVerifiedBadge.textContent = 'Verified Student ID';
        dashVerifiedBadge.style.background = '#efede6';
        dashVerifiedBadge.style.color = 'var(--emerald-700)';
      } else if (user.status === 'PENDING_APPROVAL') {
        dashVerifiedBadge.textContent = 'Pending Review';
        dashVerifiedBadge.style.background = '#fef3c7';
        dashVerifiedBadge.style.color = '#b45309';
      } else if (user.status === 'REJECTED') {
        dashVerifiedBadge.textContent = 'Action Required';
        dashVerifiedBadge.style.background = '#fee2e2';
        dashVerifiedBadge.style.color = '#b91c1c';
      } else {
        dashVerifiedBadge.textContent = 'Pending Upload';
        dashVerifiedBadge.style.background = '#fef3c7';
        dashVerifiedBadge.style.color = '#b45309';
      }
    }
  }

  authService.subscribe(renderProfileUser);
  renderProfileUser(authService.getCurrentUser());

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
    const saved = (options.getListings?.() ?? []).filter((item) => item.saved);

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
            <button type="button" class="btn-view-listing dash-view-saved-btn" data-id="${escapeHtml(item.id)}" style="margin-top: auto; width: 100%;">View item</button>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    dashSavedWrap.querySelectorAll<HTMLButtonElement>('.dash-view-saved-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-id');
        if (id) options.openItemDetails?.(id);
      });
    });
  }

  function closeDashboard(): void {
    dashContainer?.classList.remove('is-active');
    btnProfileNav?.classList.remove('is-active');
  }

  function openDashboard(): void {
    if (!dashContainer) return;
    dashContainer.classList.add('is-active');
    document.querySelectorAll('#nav-links .nav-item').forEach((el) => el.classList.remove('is-active'));
    btnProfileNav?.classList.add('is-active');
    renderProfileUser(authService.getCurrentUser());
    showProfileView();
    if (isApiConfigured()) {
      void Promise.all([dashboardService.fetchSummary(), dashboardService.fetchMyListings()])
        .then(([summary, apiListings]) => {
          if (apiListings) {
            renderMyListingsTable(apiListings);
          }
          if (summary) {
            updateCounts(
              summary.activeListingsCount,
              summary.savedItemsCount,
              summary.unreadChatsCount,
              summary.trustScore
            );
          }
        })
        .catch(() => {
          // Keep locally derived values when backend summary endpoint is unavailable.
        });
    }
  }

  btnToggleDash?.addEventListener('click', openDashboard);
  btnProfileNav?.addEventListener('click', openDashboard);
  document.getElementById('user-menu-profile')?.addEventListener('click', openDashboard);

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
