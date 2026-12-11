import { requireAuthentication } from '../utils/authNavigation';
import { authService, notificationService } from '../services/api';
import type { AuthUser, CampusNotification } from '../types/marketplace';
import { showToast } from '../utils/feedback';
import {
  initNotificationSoundUnlock,
  isNotificationSoundMuted,
  playNotificationSound,
  toggleNotificationSoundMuted,
} from '../utils/sound';

export type NavbarOverlay = 'none' | 'notifications' | 'profile' | 'mobile-menu';

let closeAllNavbarOverlays: () => void = () => {};
let navbarListenersController: AbortController | null = null;

export function closeNavbarOverlays(): void {
  closeAllNavbarOverlays();
}

export function initNavbar(): void {
  navbarListenersController?.abort();
  navbarListenersController = new AbortController();
  const { signal } = navbarListenersController;
  const topNavbarEl = document.getElementById('top-navbar');
  const navLinksEl = document.getElementById('nav-links');
  const navWaveSvg = document.getElementById('nav-wave-svg') as SVGSVGElement | null;
  const navWaveStroke = document.getElementById('nav-wave-stroke');
  const navWaveFill = document.getElementById('nav-wave-fill');
  const navItemEls = navLinksEl ? Array.from(navLinksEl.querySelectorAll<HTMLAnchorElement>('.nav-item')) : [];
  const mobileMenuBtn = document.getElementById('btn-mobile-menu');
  const mobileNavDrawer = document.getElementById('mobile-nav-drawer');
  const mobileNavLinks = mobileNavDrawer
    ? Array.from(mobileNavDrawer.querySelectorAll<HTMLAnchorElement>('.mobile-nav-link'))
    : [];
  const mobileBtnDash = document.getElementById('mobile-btn-dash');
  const mobileBtnMyListings = document.getElementById('mobile-btn-my-listings');
  const btnMyListingsNav = document.getElementById('btn-my-listings-nav');
  const mobileBtnLogin = document.getElementById('mobile-btn-login');
  const mobileBtnLogout = document.getElementById('mobile-btn-logout');
  const btnToggleDash = document.getElementById('btn-toggle-dash');
  const btnLogin = document.getElementById('btn-login');
  const btnSignup = document.getElementById('btn-signup');
  const navPrefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Authenticated user navigation elements
  const navUserMenu = document.getElementById('nav-user-menu');
  const btnUserSession = document.getElementById('btn-user-session');
  const userDropdownCard = document.getElementById('user-dropdown-card');
  const navUserAvatar = document.getElementById('nav-user-avatar');
  const navUserName = document.getElementById('nav-user-name');
  const navUserStatusDot = document.getElementById('nav-user-status-dot');
  const userDropdownFullname = document.getElementById('user-dropdown-fullname');
  const userDropdownEmail = document.getElementById('user-dropdown-email');
  const userDropdownBadge = document.getElementById('user-dropdown-badge');
  const userMenuProfile = document.getElementById('user-menu-profile');
  const userMenuMyListings = document.getElementById('user-menu-my-listings');
  const userMenuAdmin = document.getElementById('user-menu-admin');
  const btnLogout = document.getElementById('btn-logout');

  // In-App Notification Elements
  const btnNotifBell = document.getElementById('btn-notif-bell');
  const navNotifBadge = document.getElementById('nav-notif-badge');
  const notifDrawerCard = document.getElementById('notif-drawer-card');
  const notifUnreadCount = document.getElementById('notif-unread-count');
  const btnNotifMarkRead = document.getElementById('btn-notif-mark-read');
  const btnNotifSoundToggle = document.getElementById('btn-notif-sound-toggle');
  const notifList = document.getElementById('notif-list');

  initNotificationSoundUnlock();

  const renderNotifSoundButton = (): void => {
    if (!btnNotifSoundToggle) return;
    const muted = isNotificationSoundMuted();
    btnNotifSoundToggle.classList.toggle('is-muted', muted);
    btnNotifSoundToggle.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btnNotifSoundToggle.setAttribute('aria-label', muted ? 'Unmute notification sound' : 'Mute notification sound');
    btnNotifSoundToggle.setAttribute('title', muted ? 'Unmute notification sound' : 'Mute notification sound');
    btnNotifSoundToggle.innerHTML = muted
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>';
  };

  renderNotifSoundButton();

  btnNotifSoundToggle?.addEventListener(
    'click',
    (e) => {
      e.stopPropagation();
      const muted = toggleNotificationSoundMuted();
      renderNotifSoundButton();
      if (!muted) {
        playNotificationSound();
        showToast('Notification sound enabled', 'info');
      } else {
        showToast('Notification sound muted', 'info');
      }
    },
    { signal }
  );

  let activeOverlay: NavbarOverlay = 'none';

  const setActiveOverlay = (next: NavbarOverlay): void => {
    activeOverlay = next;

    const isNotifOpen = next === 'notifications';
    if (notifDrawerCard) {
      notifDrawerCard.classList.toggle('is-open', isNotifOpen);
      notifDrawerCard.setAttribute('aria-hidden', isNotifOpen ? 'false' : 'true');
    }
    btnNotifBell?.setAttribute('aria-expanded', isNotifOpen ? 'true' : 'false');

    const isProfileOpen = next === 'profile';
    if (userDropdownCard) {
      userDropdownCard.classList.toggle('is-open', isProfileOpen);
      userDropdownCard.setAttribute('aria-hidden', isProfileOpen ? 'false' : 'true');
    }
    btnUserSession?.setAttribute('aria-expanded', isProfileOpen ? 'true' : 'false');

    const isMobileMenuOpen = next === 'mobile-menu';
    if (mobileNavDrawer) {
      mobileNavDrawer.classList.toggle('is-open', isMobileMenuOpen);
      mobileNavDrawer.setAttribute('aria-hidden', isMobileMenuOpen ? 'false' : 'true');
    }
    mobileMenuBtn?.setAttribute('aria-expanded', isMobileMenuOpen ? 'true' : 'false');
  };

  closeAllNavbarOverlays = () => {
    setActiveOverlay('none');
  };

  setActiveOverlay('none');

  function renderNotifications(notifs: CampusNotification[]): void {
    if (!notifList || !navNotifBadge || !notifUnreadCount) return;

    const unread = notifs.filter((n) => !n.read);
    const unreadCount = unread.length;

    if (unreadCount > 0) {
      navNotifBadge.style.display = 'flex';
      navNotifBadge.textContent = String(unreadCount);
      notifUnreadCount.textContent = `${unreadCount} unread`;
    } else {
      navNotifBadge.style.display = 'none';
      notifUnreadCount.textContent = 'All read';
    }

    if (notifs.length === 0) {
      notifList.innerHTML = `
        <div style="padding: 28px 16px; text-align: center; color: var(--polar-500); font-size: 13px;">
          No campus notifications yet.
        </div>
      `;
      return;
    }

    notifList.innerHTML = notifs
      .map((n) => {
        const typeClass =
          n.type === 'CHAT'
            ? 'type-chat'
            : n.type === 'VERIFICATION'
              ? 'type-verif'
              : n.type === 'LISTING_OFFER'
                ? 'type-offer'
                : 'type-alert';

        const iconSvg =
          n.type === 'CHAT'
            ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>'
            : n.type === 'VERIFICATION'
              ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>'
              : n.type === 'LISTING_OFFER'
                ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"></path><line x1="12" y1="6" x2="12" y2="8"></line><line x1="12" y1="16" x2="12" y2="18"></line></svg>'
                : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

        return `
          <div class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-id="${n.id}">
            <div class="notif-item-icon ${typeClass}">
              ${iconSvg}
            </div>
            <div class="notif-item-body">
              <div class="notif-item-title">
                <span>${n.title}</span>
                <span class="notif-item-time">${n.timestamp}</span>
              </div>
              <div class="notif-item-text">${n.message}</div>
            </div>
            ${n.read ? '' : '<span class="notif-item-dot" aria-hidden="true"></span>'}
            <button type="button" class="btn-notif-dismiss" data-dismiss-id="${n.id}" aria-label="Dismiss notification" title="Dismiss">&times;</button>
          </div>
        `;
      })
      .join('');
  }

  notificationService.subscribe((notifs) => renderNotifications(notifs));

  function renderNavbarSession(user: AuthUser | null): void {
    if (user && authService.isAuthenticated()) {
      if (btnLogin) btnLogin.style.display = 'none';
      if (btnSignup) btnSignup.style.display = 'none';
      if (navUserMenu) navUserMenu.style.display = 'flex';

      const initial = (user.fullName || 'S').charAt(0).toUpperCase();
      const firstName = (user.fullName || 'Student').split(' ')[0] || 'Student';
      const isApproved = user.status === 'APPROVED';
      const isPending = user.status === 'PENDING_APPROVAL' || user.status === 'PENDING_UPLOAD';

      if (navUserAvatar) navUserAvatar.textContent = initial;
      if (navUserName) navUserName.textContent = firstName;
      if (navUserStatusDot) {
        navUserStatusDot.classList.toggle('is-pending', !isApproved);
        navUserStatusDot.title = isApproved ? 'Verified Student' : isPending ? 'Pending Verification' : 'Verification Required';
      }

      if (userDropdownFullname) userDropdownFullname.textContent = user.fullName;
      if (userDropdownEmail) userDropdownEmail.textContent = user.email;
      if (userDropdownBadge) {
        userDropdownBadge.textContent = isApproved
          ? 'Verified Student'
          : isPending
            ? 'Pending Review'
            : user.status === 'REJECTED'
              ? 'Action Required'
              : 'Pending Upload';
        userDropdownBadge.className = `user-dropdown-badge ${isApproved ? '' : user.status === 'REJECTED' ? 'is-rejected' : 'is-pending'}`;
      }

      if (btnMyListingsNav) btnMyListingsNav.style.display = 'inline-flex';
      if (mobileBtnMyListings) mobileBtnMyListings.style.display = 'flex';
      if (mobileBtnLogin) mobileBtnLogin.style.display = 'none';
      if (mobileBtnLogout) mobileBtnLogout.style.display = 'flex';
      void notificationService.fetchNotifications();
    } else {
      if (btnLogin) btnLogin.style.display = 'inline-flex';
      if (btnSignup) btnSignup.style.display = 'inline-flex';
      if (navUserMenu) navUserMenu.style.display = 'none';
      if (btnMyListingsNav) btnMyListingsNav.style.display = 'none';
      if (mobileBtnMyListings) mobileBtnMyListings.style.display = 'none';
      setActiveOverlay('none');

      if (mobileBtnLogin) mobileBtnLogin.style.display = 'flex';
      if (mobileBtnLogout) mobileBtnLogout.style.display = 'none';
      notificationService.clearNotifications();
    }
  }

  // Subscribe to reactive auth session changes
  authService.subscribe((user) => renderNavbarSession(user));
  renderNavbarSession(authService.getCurrentUser());

  // Notification Bell & Drawer Handlers
  if (btnNotifBell && notifDrawerCard) {
    btnNotifBell.addEventListener(
      'click',
      (e) => {
        e.stopPropagation();
        if (!requireAuthentication(() => setActiveOverlay('notifications'), 'Please sign in to view your notifications.')) return;
        setActiveOverlay(activeOverlay === 'notifications' ? 'none' : 'notifications');
      },
      { signal }
    );

    btnNotifMarkRead?.addEventListener(
      'click',
      async (e) => {
        e.stopPropagation();
        await notificationService.markAllAsRead();
      },
      { signal }
    );

    notifList?.addEventListener(
      'click',
      async (e) => {
        const target = e.target as HTMLElement | null;
        const dismissBtn = target?.closest<HTMLElement>('.btn-notif-dismiss');
        if (dismissBtn) {
          e.stopPropagation();
          const dismissId = dismissBtn.getAttribute('data-dismiss-id');
          if (dismissId) {
            await notificationService.dismissNotification(dismissId);
          }
          return;
        }

        const itemEl = target?.closest<HTMLElement>('.notif-item');
        if (!itemEl) return;

        const notifId = itemEl.getAttribute('data-notif-id');
        if (!notifId) return;

        // Close immediately on click before async API/navigation work
        setActiveOverlay('none');

        await notificationService.markAsRead(notifId);
        const allNotifs = notificationService.getNotifications();
        const notif = allNotifs.find((n) => n.id === notifId);

        if (notif?.type === 'CHAT') {
          const openInboxFn = (window as unknown as { openInboxModal?: () => void }).openInboxModal;
          if (typeof openInboxFn === 'function') openInboxFn();
        } else if (notif?.type === 'VERIFICATION') {
          const openStatusFn = (window as unknown as { openIdVerificationModal?: () => void }).openIdVerificationModal;
          if (typeof openStatusFn === 'function') openStatusFn();
        }
      },
      { signal }
    );
  }

  if (btnUserSession && userDropdownCard) {
    btnUserSession.addEventListener(
      'click',
      (e) => {
        e.stopPropagation();
        setActiveOverlay(activeOverlay === 'profile' ? 'none' : 'profile');
      },
      { signal }
    );
  }

  const handleOutsideInteraction = (e: Event): void => {
    if (activeOverlay === 'none') return;
    const target = e.target as Node | null;
    if (!target) return;

    if (activeOverlay === 'notifications') {
      if (notifDrawerCard?.contains(target) || btnNotifBell?.contains(target)) return;
      setActiveOverlay('none');
    } else if (activeOverlay === 'profile') {
      if (userDropdownCard?.contains(target) || btnUserSession?.contains(target)) return;
      setActiveOverlay('none');
    } else if (activeOverlay === 'mobile-menu') {
      if (mobileNavDrawer?.contains(target) || mobileMenuBtn?.contains(target)) return;
      setActiveOverlay('none');
    }
  };

  // Capture phase ensures outside clicks close overlays even if a target calls stopPropagation()
  document.addEventListener('pointerdown', handleOutsideInteraction, { capture: true, signal });
  document.addEventListener('click', handleOutsideInteraction, { capture: true, signal });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && activeOverlay !== 'none') {
        setActiveOverlay('none');
      }
    },
    { signal }
  );
  window.addEventListener('popstate', () => setActiveOverlay('none'), { signal });

  userMenuProfile?.addEventListener(
    'click',
    () => {
      setActiveOverlay('none');
    },
    { signal }
  );

  userMenuMyListings?.addEventListener(
    'click',
    () => {
      setActiveOverlay('none');
    },
    { signal }
  );

  btnMyListingsNav?.addEventListener(
    'click',
    () => {
      setActiveOverlay('none');
    },
    { signal }
  );

  mobileBtnMyListings?.addEventListener(
    'click',
    () => {
      setActiveOverlay('none');
    },
    { signal }
  );

  userMenuAdmin?.addEventListener(
    'click',
    () => {
      setActiveOverlay('none');
      const openAdminFn = (window as unknown as { openAdminDashboard?: () => void }).openAdminDashboard;
      if (typeof openAdminFn === 'function') openAdminFn();
    },
    { signal }
  );

  const handleLogout = async () => {
    setActiveOverlay('none');
    await authService.logout();
    showToast('You have been signed out successfully', 'success');
  };

  btnLogout?.addEventListener('click', handleLogout, { signal });
  mobileBtnLogout?.addEventListener('click', handleLogout, { signal });

  if (topNavbarEl) {
    topNavbarEl.addEventListener('mousemove', (e) => {
      const rect = topNavbarEl.getBoundingClientRect();
      topNavbarEl.style.setProperty('--glow-x', `${(e.clientX - rect.left).toFixed(1)}px`);
      topNavbarEl.style.setProperty('--glow-y', `${(e.clientY - rect.top).toFixed(1)}px`);
    });
  }

  const setMobileMenuOpen = (open: boolean): void => {
    setActiveOverlay(open ? 'mobile-menu' : 'none');
  };

  if (mobileMenuBtn && mobileNavDrawer) {
    mobileMenuBtn.addEventListener(
      'click',
      (e) => {
        e.stopPropagation();
        setActiveOverlay(activeOverlay === 'mobile-menu' ? 'none' : 'mobile-menu');
      },
      { signal }
    );
  }

  if (mobileBtnDash) {
    mobileBtnDash.addEventListener('click', () => {
      setMobileMenuOpen(false);
      if (userMenuProfile) userMenuProfile.click();
      else btnToggleDash?.click();
    });
  }

  if (mobileBtnLogin) {
    mobileBtnLogin.addEventListener('click', () => {
      setMobileMenuOpen(false);
      if (btnLogin) {
        btnLogin.click();
      } else {
        document.getElementById('modal-auth')?.classList.add('is-open');
      }
    });
  }

  if (navLinksEl && navWaveSvg && navWaveStroke && navWaveFill && navItemEls.length) {
    const sectionPairs = navItemEls
      .map((item) => {
        const href = item.getAttribute('href') || '';
        const el = href.startsWith('#') ? document.querySelector(href) : null;
        return el ? { href, item, el } : null;
      })
      .filter((pair): pair is { href: string; item: HTMLAnchorElement; el: Element } => pair !== null);

    let activeEl = navItemEls[0];
    let hoveredEl: HTMLAnchorElement | null = null;
    let currentActiveHref = '#stage';
    let clickLockHref: string | null = null;
    let clickLockTimer: number | undefined;

    let curX = 0;
    let curW = 0;
    let targetX = 0;
    let targetW = 0;
    let waveInitialized = false;
    let waveRafId = 0;
    let waveLastTs = 0;

    const drawWaveArch = (ax: number, aw: number): void => {
      const W = navLinksEl.clientWidth;
      const H = navLinksEl.clientHeight;
      if (W <= 0 || H <= 0 || aw <= 0) return;

      navWaveSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);

      const by = H - 2;
      const ty = 2.5;
      const span = Math.max(12, by - ty);
      const axL = Math.max(0, ax);
      const axR = Math.min(W, ax + aw);
      const widthClamped = Math.max(20, axR - axL);
      const fl = Math.min(18, widthClamped * 0.24);
      const flareL = Math.max(0, axL - fl);
      const flareR = Math.min(W, axR + fl);
      const shoulderY = ty + span * 0.44;
      const midX = axL + widthClamped * 0.5;
      const rTop = Math.min(widthClamped * 0.34, span * 0.44);

      const d =
        `M 0,${by.toFixed(1)} ` +
        `L ${flareL.toFixed(1)},${by.toFixed(1)} ` +
        `C ${(flareL + (axL - flareL) * 0.58).toFixed(1)},${by.toFixed(1)} ` +
        `${axL.toFixed(1)},${(by - (by - shoulderY) * 0.42).toFixed(1)} ` +
        `${axL.toFixed(1)},${shoulderY.toFixed(1)} ` +
        `C ${axL.toFixed(1)},${(ty + 1.5).toFixed(1)} ` +
        `${(axL + rTop * 0.55).toFixed(1)},${ty.toFixed(1)} ` +
        `${midX.toFixed(1)},${ty.toFixed(1)} ` +
        `C ${(axR - rTop * 0.55).toFixed(1)},${ty.toFixed(1)} ` +
        `${axR.toFixed(1)},${(ty + 1.5).toFixed(1)} ` +
        `${axR.toFixed(1)},${shoulderY.toFixed(1)} ` +
        `C ${axR.toFixed(1)},${(by - (by - shoulderY) * 0.42).toFixed(1)} ` +
        `${(axR + (flareR - axR) * 0.42).toFixed(1)},${by.toFixed(1)} ` +
        `${flareR.toFixed(1)},${by.toFixed(1)} ` +
        `L ${W.toFixed(1)},${by.toFixed(1)}`;

      navWaveStroke.setAttribute('d', d);
      navWaveFill.setAttribute('d', d);
    };

    const stepWaveArch = (ts: number): void => {
      const dt = waveLastTs ? Math.min(0.05, (ts - waveLastTs) / 1000) : 0.016;
      waveLastTs = ts;
      const alpha = 1 - Math.exp(-16 * dt);
      curX += (targetX - curX) * alpha;
      curW += (targetW - curW) * alpha;

      if (Math.abs(targetX - curX) < 0.12 && Math.abs(targetW - curW) < 0.12) {
        curX = targetX;
        curW = targetW;
        drawWaveArch(curX, curW);
        waveRafId = 0;
        waveLastTs = 0;
        return;
      }

      drawWaveArch(curX, curW);
      waveRafId = requestAnimationFrame(stepWaveArch);
    };

    const syncArchFocus = (immediate = false): void => {
      const focusEl = hoveredEl || activeEl;
      if (!focusEl) return;

      navItemEls.forEach((el) => {
        el.classList.toggle('is-arch-focus', el === focusEl);
      });

      const x = focusEl.offsetLeft;
      const w = focusEl.offsetWidth;
      if (w <= 0) return;

      targetX = x;
      targetW = w;

      if (!waveInitialized || immediate || navPrefersReducedMotion) {
        waveInitialized = true;
        curX = targetX;
        curW = targetW;
        if (waveRafId) {
          cancelAnimationFrame(waveRafId);
          waveRafId = 0;
          waveLastTs = 0;
        }
        drawWaveArch(curX, curW);
        return;
      }

      if (!waveRafId) {
        waveLastTs = 0;
        waveRafId = requestAnimationFrame(stepWaveArch);
      }
    };

    navItemEls.forEach((item) => {
      item.addEventListener('mouseenter', () => {
        hoveredEl = item;
        syncArchFocus(false);
      });
      item.addEventListener('focus', () => {
        hoveredEl = item;
        syncArchFocus(false);
      });
      item.addEventListener('blur', () => {
        requestAnimationFrame(() => {
          if (!navLinksEl.contains(document.activeElement) && !navLinksEl.matches(':hover')) {
            hoveredEl = null;
            syncArchFocus(false);
          }
        });
      });
    });

    navLinksEl.addEventListener('mouseleave', () => {
      hoveredEl = null;
      syncArchFocus(false);
    });

    const setActiveNavItem = (targetHref: string, immediate = false): void => {
      const match = sectionPairs.find((p) => p.href === targetHref) || sectionPairs[0];
      if (!match) return;

      currentActiveHref = match.href;
      activeEl = match.item;
      navItemEls.forEach((el) => {
        el.classList.toggle('is-active', el === match.item);
      });
      mobileNavLinks.forEach((el) => {
        el.classList.toggle('is-active', el.getAttribute('href') === match.href);
      });

      syncArchFocus(immediate);
    };

    const updateActiveSection = (): void => {
      if (clickLockHref) {
        setActiveNavItem(clickLockHref);
        return;
      }

      const scrollY = window.scrollY || window.pageYOffset || 0;
      if (scrollY < 140) {
        setActiveNavItem('#stage');
        return;
      }

      const probeY = scrollY + Math.min(window.innerHeight * 0.34, 280);
      const topSections = sectionPairs
        .filter(p => p.el.getClientRects().length > 0)
        .map((p) => ({
          href: p.href,
          top: p.el.getBoundingClientRect().top + scrollY,
        }))
        .sort((a, b) => a.top - b.top);

      let detectedHref = '#stage';
      for (const sec of topSections) {
        if (probeY >= sec.top - 40) {
          detectedHref = sec.href;
        }
      }

      if (detectedHref !== currentActiveHref || !waveInitialized) {
        setActiveNavItem(detectedHref);
      }
    };

    navItemEls.forEach((item) => {
      item.addEventListener('click', () => {
        const href = item.getAttribute('href');
        if (!href) return;
        clickLockHref = href;
        setActiveNavItem(href);
        window.clearTimeout(clickLockTimer);
        clickLockTimer = window.setTimeout(() => {
          clickLockHref = null;
          updateActiveSection();
        }, 850);
      });
    });

    mobileNavLinks.forEach((link) => {
      link.addEventListener('click', () => {
        const href = link.getAttribute('href');
        setMobileMenuOpen(false);
        if (!href) return;
        clickLockHref = href;
        setActiveNavItem(href);
        window.clearTimeout(clickLockTimer);
        clickLockTimer = window.setTimeout(() => {
          clickLockHref = null;
          updateActiveSection();
        }, 850);
      });
    });

    let scrollTicking = false;
    window.addEventListener(
      'scroll',
      () => {
        if (!scrollTicking) {
          scrollTicking = true;
          requestAnimationFrame(() => {
            scrollTicking = false;
            updateActiveSection();
          });
        }
      },
      { passive: true }
    );

    window.addEventListener('resize', () => {
      if (window.innerWidth > 980) {
        setMobileMenuOpen(false);
      }
      syncArchFocus(true);
      updateActiveSection();
    });

    requestAnimationFrame(() => {
      setActiveNavItem('#stage', true);
      updateActiveSection();
    });
  }
}
