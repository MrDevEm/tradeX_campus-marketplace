import { configureAuthenticationNavigation, resumeAfterAuthentication } from '../src/utils/authNavigation';
import '../src/styles/index.css';
import 'cropperjs/dist/cropper.css';
import './admin.css';

import { initAdmin } from '../src/features/admin.ts';
import { authService } from '../src/services/api/auth.service.ts';
import { chatService } from '../src/services/api/chat.service.ts';
import { getStoredAuthToken } from '../src/services/api/client.ts';
import { listingsService } from '../src/services/api/listings.service.ts';
import { isApiConfigured } from '../src/config/env.ts';
import { installImageFallbackHandler } from '../src/utils/imageVariants.ts';
import type { Listing } from '../src/types/marketplace.ts';
import type { MarketplaceController } from '../src/features/marketplace.ts';

let adminInitialized = false;
let listingsCache: Listing[] = [];
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error('Error notifying subscriber:', e);
    }
  });
}

const standaloneMarketplaceCtrl: MarketplaceController = {
  openItemDetails: (id: string) => {
    console.log('[Admin] Open item details:', id);
  },
  openCreateListingModal: () => {
    const tabProducts = document.getElementById('admin-tab-btn-products');
    const panel = document.getElementById('admin-add-product-panel');
    tabProducts?.click();
    if (panel) panel.style.display = 'block';
  },
  getListings: () => listingsCache,
  getSelectedListing: () => listingsCache[0],
  addListing: (listing: Listing) => {
    listingsCache = [listing, ...listingsCache.filter(item => item.id !== listing.id)];
    notifySubscribers();
  },
  deleteListing: (id: string) => {
    listingsCache = listingsCache.filter((item) => item.id !== id);
    notifySubscribers();
  },
  updateListing: (id: string, updates: Partial<Listing>) => {
    listingsCache = listingsCache.map((item) => (item.id === id ? { ...item, ...updates } : item));
    notifySubscribers();
  },
  subscribe: (fn: () => void) => {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  },
};

async function syncLiveListings() {
  try {
    const liveListings = await listingsService.fetchListings();
    if (Array.isArray(liveListings)) {
      listingsCache = liveListings;
      notifySubscribers();
    }
  } catch (err) {
    console.warn('[Admin] Fallback to cached seed listings:', err);
  }
}

function updateStaffProfileUI() {
  const user = authService.getCurrentUser();
  if (user) {
    const staffEmailEl = document.getElementById('admin-staff-email');
    const staffAvatarEl = document.getElementById('admin-staff-avatar');
    const dropdownNameEl = document.getElementById('admin-dropdown-staff-name');
    const dropdownEmailEl = document.getElementById('admin-dropdown-staff-email');

    if (staffEmailEl) staffEmailEl.textContent = user.email || 'admin@mu.edu.et';
    if (dropdownEmailEl) dropdownEmailEl.textContent = user.email || 'admin@mu.edu.et';
    if (dropdownNameEl) dropdownNameEl.textContent = user.fullName || 'Staff Administrator';

    if (staffAvatarEl) {
      const nameSource = user.fullName || user.email || 'Admin';
      const initials = nameSource
        .split(/[ @._]/)
        .filter(Boolean)
        .map((s: string) => s[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
      staffAvatarEl.textContent = initials || 'CA';
    }
  }
}

async function updateTelemetryStatus() {
  try {
    const start = performance.now();
    const res = await fetch('/api/health/ready');
    const elapsed = Math.max(1, Math.round(performance.now() - start));
    const latencyEl = document.getElementById('admin-telemetry-latency');
    if (latencyEl) {
      latencyEl.textContent = `${elapsed}ms`;
      latencyEl.style.color = res.ok ? 'var(--admin-emerald)' : 'var(--admin-rose)';
    }
  } catch {
    const latencyEl = document.getElementById('admin-telemetry-latency');
    if (latencyEl) {
      latencyEl.textContent = 'online';
    }
  }
}

function launchAdminConsole() {
  document.body.classList.add('is-authenticated');

  if (!adminInitialized) {
    initAdmin(standaloneMarketplaceCtrl);
    adminInitialized = true;
    syncLiveListings();
    updateStaffProfileUI();
    updateTelemetryStatus();

    if (isApiConfigured()) {
      chatService.connectWebSocket(getStoredAuthToken() || undefined);
      chatService.onMarketplaceEvent((evt) => {
        if (evt.type === 'listing-created') {
          listingsCache = [evt.listing, ...listingsCache.filter((item) => item.id !== evt.listing.id)];
          notifySubscribers();
        } else if (evt.type === 'listing-updated') {
          const isAvailable = !evt.listing.sold && (!evt.listing.status || evt.listing.status === 'ACTIVE');
          if (!isAvailable) {
            listingsCache = listingsCache.filter((item) => item.id !== evt.listing.id);
          } else if (listingsCache.some((item) => item.id === evt.listing.id)) {
            listingsCache = listingsCache.map((item) => (item.id === evt.listing.id ? evt.listing : item));
          } else {
            listingsCache = [evt.listing, ...listingsCache];
          }
          notifySubscribers();
        } else if (evt.type === 'listing-deleted') {
          listingsCache = listingsCache.filter((item) => item.id !== evt.id);
          notifySubscribers();
        }
      });
    }
  }

  // Ensure Exit buttons navigate to main marketplace
  const exitBtn = document.getElementById('btn-exit-admin');
  const mobileExitBtn = document.getElementById('btn-admin-mobile-exit');
  const exitMarketplaceUrl = 'https://tradex-campus.onrender.com';

  [exitBtn, mobileExitBtn].forEach((btn) => {
    if (!btn) return;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = exitMarketplaceUrl;
    });
  });

  // Staff Profile Dropdown Menu Toggle
  const staffChipBtn = document.getElementById('admin-staff-chip-btn');
  const staffDropdown = document.getElementById('admin-staff-dropdown');

  staffChipBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!staffDropdown) return;
    const isOpen = staffDropdown.style.display !== 'none';
    staffDropdown.style.display = isOpen ? 'none' : 'flex';
    staffChipBtn.classList.toggle('is-open', !isOpen);
    staffChipBtn.setAttribute('aria-expanded', String(!isOpen));
  });

  document.addEventListener('click', (e) => {
    if (staffDropdown && staffDropdown.style.display !== 'none') {
      const target = e.target as Node;
      if (!staffDropdown.contains(target) && !staffChipBtn?.contains(target)) {
        staffDropdown.style.display = 'none';
        staffChipBtn?.classList.remove('is-open');
        staffChipBtn?.setAttribute('aria-expanded', 'false');
      }
    }
  });

  // Wire Top Command Bar, Dropdown & Sidebar Sign Out
  const handleLogout = async () => {
    try {
      await authService.logout();
    } catch (err) {
      console.warn('[Admin] Logout error:', err);
    }
    try {
      localStorage.removeItem('tradex_auth_token');
      localStorage.removeItem('tradex_auth_user');
      sessionStorage.clear();
    } catch {
      // ignore
    }
    document.body.classList.remove('is-authenticated');
    window.location.reload();
  };

  const sidebarSignoutBtn = document.getElementById('btn-admin-signout');
  const topLogoutBtn = document.getElementById('btn-admin-top-logout');
  const dropdownSignoutBtn = document.getElementById('btn-admin-dropdown-signout');

  sidebarSignoutBtn?.addEventListener('click', handleLogout);
  topLogoutBtn?.addEventListener('click', handleLogout);
  dropdownSignoutBtn?.addEventListener('click', handleLogout);

  // Global search shortcut (Ctrl+K or Cmd+K)
  const searchInput = document.getElementById('admin-global-search-input') as HTMLInputElement | null;
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      searchInput?.focus();
    }
  });

  // Global quick-search input handler (filters active tab or jumps to sections)
  searchInput?.addEventListener('input', (e) => {
    const term = (e.target as HTMLInputElement).value.trim().toLowerCase();
    if (!term) return;

    if (term.startsWith('prod') || term.startsWith('item')) {
      document.getElementById('admin-tab-btn-products')?.click();
    } else if (term.startsWith('verif') || term.startsWith('id')) {
      document.getElementById('admin-tab-btn-verif')?.click();
    } else if (term.startsWith('rep')) {
      document.getElementById('admin-tab-btn-reports')?.click();
    } else if (term.startsWith('stud')) {
      document.getElementById('admin-tab-btn-students')?.click();
    } else if (term.startsWith('set')) {
      document.getElementById('admin-tab-btn-settings')?.click();
    }
  });
}

function setupAuthGate() {
  configureAuthenticationNavigation(() => {
    document.body.classList.remove('is-authenticated');
    document.getElementById('admin-auth-email')?.focus();
  });
  const form = document.getElementById('admin-login-form') as HTMLFormElement | null;
  const emailInput = document.getElementById('admin-auth-email') as HTMLInputElement | null;
  const passInput = document.getElementById('admin-auth-password') as HTMLInputElement | null;
  const errorBox = document.getElementById('admin-login-error');
  const submitBtn = document.getElementById('btn-admin-submit') as HTMLButtonElement | null;
  const togglePassBtn = document.getElementById('btn-toggle-admin-password') as HTMLButtonElement | null;
  const eyeShow = togglePassBtn?.querySelector('.admin-eye-icon-show') as HTMLElement | null;
  const eyeHide = togglePassBtn?.querySelector('.admin-eye-icon-hide') as HTMLElement | null;

  // Toggle password visibility (show / hide)
  togglePassBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!passInput) return;
    const isPassword = passInput.type === 'password';
    passInput.type = isPassword ? 'text' : 'password';

    if (eyeShow && eyeHide) {
      eyeShow.style.display = isPassword ? 'none' : 'block';
      eyeHide.style.display = isPassword ? 'block' : 'none';
    }

    const label = isPassword ? 'Hide password' : 'Show password';
    togglePassBtn.setAttribute('aria-label', label);
    togglePassBtn.setAttribute('title', label);
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!emailInput || !passInput) return;

    const email = emailInput.value.trim();
    const password = passInput.value;

    if (errorBox) {
      errorBox.style.display = 'none';
      errorBox.textContent = '';
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Logging in...</span>';
    }

    try {
      const session = await authService.login({ email, password });
      if (!session || !session.user) {
        throw new Error('Authentication failed. Please check your credentials.');
      }

      if (session.user.role !== 'ADMIN' && session.user.role !== 'SUPERADMIN') {
        await authService.logout();
        throw new Error('Please sign in with a campus staff account to access this area.');
      }

      launchAdminConsole();
      resumeAfterAuthentication();
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err instanceof Error ? err.message : 'Login failed. Please verify credentials.';
        errorBox.style.display = 'block';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Login</span>';
      }
    }
  });

  // Check if existing session has ADMIN or SUPERADMIN role
  const currentUser = authService.getCurrentUser();
  if (authService.isAuthenticated() && currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'SUPERADMIN')) {
    launchAdminConsole();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  installImageFallbackHandler();
  setupAuthGate();
});
