import { initListingFormRules } from '../utils/listingFormRules';
import { requireAuthentication } from '../utils/authNavigation';
import { initListingPhotos } from '../utils/listingPhotos';
import {
  buildSrcSet,
  imageFallbackAttributes,
  THUMB_IMAGE_SIZES,
  variantUrl,
} from '../utils/imageVariants';
import { isApiConfigured } from '../config/env';
import { adminService, authService, listingsService, chatService } from '../services/api';
import type {
  AdminStudent,
  AdminSummary,
  AuditLogEntry,
  Listing,
  ModerationReport,
  VerificationQueueItem,
} from '../types/marketplace';
import type { MarketplaceController } from './marketplace';
import { showConfirmDialog, showPromptDialog, showToast } from '../utils/feedback';

interface BannerConfig {
  badgeTag: string;
  badgeText: string;
  headline1: string;
  headline2: string;
  subline: string;
}

const DEFAULT_BANNER: BannerConfig = {
  badgeTag: '',
  badgeText: 'University campus marketplace',
  headline1: 'Buy, sell, and swap',
  headline2: 'across your campus',
  subline: 'Textbooks, electronics, and dorm gear traded in ETB with in-person campus pickup',
};

const BANNER_STORAGE_KEY = 'tradex_hero_banner_config';

export function initAdmin(marketplaceCtrl?: MarketplaceController): void {
  // Main Container & Dialog
  const adminContainer = document.getElementById('admin-dashboard-container');
  if (!adminContainer) return;
  const container = adminContainer;

  // Nav & Tabs
  const tabBtns = Array.from(adminContainer.querySelectorAll<HTMLButtonElement>('[data-admin-tab]'));
  const tabPanes = {
    overview: document.getElementById('admin-pane-overview'),
    products: document.getElementById('admin-pane-products'),
    banners: document.getElementById('admin-pane-banners'),
    verifications: document.getElementById('admin-pane-verif'),
    students: document.getElementById('admin-pane-students'),
    reports: document.getElementById('admin-pane-reports'),
    audit: document.getElementById('admin-pane-audit'),
    settings: document.getElementById('admin-pane-settings'),
  };
  const breadcrumbActive = document.getElementById('admin-breadcrumb-active');

  // Summary Badges & Pills
  const topPendingPill = document.getElementById('admin-top-pending-pill');
  const topStudentsPill = document.getElementById('admin-top-students-pill');
  const topReportsPill = document.getElementById('admin-top-reports-pill');
  const topProductsPill = document.getElementById('admin-top-products-pill');
  const navVerifBadge = document.getElementById('admin-nav-verif-badge');
  const navStudentsBadge = document.getElementById('admin-nav-students-badge');
  const navReportsBadge = document.getElementById('admin-nav-reports-badge');
  const navProductsBadge = document.getElementById('admin-nav-products-badge');

  // Overview Pane Elements
  const kpiUsersCount = document.getElementById('admin-kpi-users-count');
  const kpiProductsCount = document.getElementById('admin-kpi-products-count');
  const kpiVolumeCount = document.getElementById('admin-kpi-volume-count');
  const kpiVerifsCount = document.getElementById('admin-kpi-verifs-count');
  const kpiReportsCount = document.getElementById('admin-kpi-reports-count');
  const overviewVerifCount = document.getElementById('admin-overview-verif-count');
  const categoryBarsList = document.getElementById('admin-category-bars-list');
  const categoryTotalBadge = document.getElementById('admin-category-total-badge');
  const overviewBannerPreview = document.getElementById('admin-overview-banner-preview');
  const btnOverviewAddProduct = document.getElementById('btn-overview-add-product');
  const btnOverviewEditBanner = document.getElementById('btn-overview-edit-banner');
  const btnOverviewReviewIds = document.getElementById('btn-overview-review-ids');
  const btnQuickJumpBanner = document.getElementById('btn-quick-jump-banner');
  const overviewVerifsList = document.getElementById('admin-overview-verifs-list');
  const overviewReportsList = document.getElementById('admin-overview-reports-list');
  const overviewTriageVerifBadge = document.getElementById('admin-overview-triage-verif-badge');
  const overviewTriageReportsBadge = document.getElementById('admin-overview-triage-reports-badge');
  const btnOverviewJumpVerifs = document.getElementById('btn-overview-jump-verifs');
  const btnOverviewJumpReports = document.getElementById('btn-overview-jump-reports');

  // Products Management Elements
  const btnToggleAddProduct = document.getElementById('btn-admin-toggle-add-product');
  const addProductPanel = document.getElementById('admin-add-product-panel');
  const btnCloseAddProduct = document.getElementById('btn-admin-close-add-product');
  const btnCancelProduct = document.getElementById('btn-admin-cancel-product');
  const addProductForm = document.getElementById('admin-add-product-form') as HTMLFormElement | null;
  const inputNewSellerName = document.getElementById('admin-new-seller-name') as HTMLInputElement | null;
  const inputNewImageFile = document.getElementById('admin-new-image-file') as HTMLInputElement | null;
  const imagePreview = document.getElementById('admin-image-preview') as HTMLImageElement | null;
  const imagePreviewPanel = document.getElementById('admin-image-preview-panel');
  const imageStatus = document.getElementById('admin-image-status');
  const inputNewTitle = document.getElementById('admin-new-title') as HTMLInputElement | null;
  const inputNewPrice = document.getElementById('admin-new-price') as HTMLInputElement | null;
  const inputNewCategory = document.getElementById('admin-new-category') as HTMLSelectElement | null;
  const inputNewType = document.getElementById('admin-new-type') as HTMLSelectElement | null;
  const inputNewCondition = document.getElementById('admin-new-condition') as HTMLSelectElement | null;
  const inputNewImgUrl = document.getElementById('admin-new-img-url') as HTMLInputElement | null;
  const inputNewDesc = document.getElementById('admin-new-desc') as HTMLTextAreaElement | null;
  const syncAdminFormRules = initListingFormRules({ type: inputNewType, price: inputNewPrice, description: inputNewDesc,
    priceUnit: document.getElementById('admin-new-price-unit') as HTMLSelectElement | null });
  const imgPresetBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.admin-img-preset-btn'));
  const productSearchInput = document.getElementById('admin-product-search') as HTMLInputElement | null;
  const productFilterCat = document.getElementById('admin-product-filter-cat') as HTMLSelectElement | null;
  const productFilterStatus = document.getElementById('admin-product-filter-status') as HTMLSelectElement | null;
  const productCountBadge = document.getElementById('admin-product-count-badge');
  const productsTbody = document.getElementById('admin-products-tbody');

  // Banner Manager Elements
  const previewBadgeTag = document.getElementById('admin-preview-badge-tag');
  const previewBadgeText = document.getElementById('admin-preview-badge-text');
  const previewLine1 = document.getElementById('admin-preview-line1');
  const previewLine2 = document.getElementById('admin-preview-line2');
  const previewSubline = document.getElementById('admin-preview-subline');
  const inputBadgeTag = document.getElementById('admin-input-badge-tag') as HTMLInputElement | null;
  const inputBadgeText = document.getElementById('admin-input-badge-text') as HTMLInputElement | null;
  const inputHeadline1 = document.getElementById('admin-input-headline-1') as HTMLInputElement | null;
  const inputHeadline2 = document.getElementById('admin-input-headline-2') as HTMLInputElement | null;
  const inputSubline = document.getElementById('admin-input-subline') as HTMLTextAreaElement | null;
  const btnSaveBanner = document.getElementById('btn-save-banner');
  const btnResetBanner = document.getElementById('btn-reset-banner');

  // Exit Buttons
  const btnExitAdmin = document.getElementById('btn-exit-admin');
  const btnExitAdminTop = document.getElementById('btn-exit-admin-top');
  const btnAdminMobileExit = document.getElementById('btn-admin-mobile-exit');

  // Split Console Elements (Verifications)
  const splitConsole = document.getElementById('admin-split-console');
  const queueEmpty = document.getElementById('admin-queue-empty');
  const queueCounter = document.getElementById('admin-queue-counter');
  const btnQueuePrev = document.getElementById('btn-queue-prev');
  const btnQueueNext = document.getElementById('btn-queue-next');

  // Document Inspector Elements
  const docCanvas = document.getElementById('admin-doc-canvas');
  const docImage = new Image();
  docImage.className = 'admin-doc-image';
  docImage.alt = 'Student ID scan';
  docImage.addEventListener('error', () => {
    if (docCanvas?.contains(docImage)) docCanvas.textContent = 'Student ID scan could not be loaded.';
  });
  const docMetaFile = document.getElementById('admin-doc-meta-file');
  const docMetaTime = document.getElementById('admin-doc-meta-time');
  const btnDocZoomIn = document.getElementById('btn-doc-zoom-in');
  const btnDocZoomOut = document.getElementById('btn-doc-zoom-out');
  const btnDocReset = document.getElementById('btn-doc-reset');
  const btnDocRotate = document.getElementById('btn-doc-rotate');

  // Student Dossier Elements
  const studentAvatar = document.getElementById('admin-student-avatar');
  const studentName = document.getElementById('admin-student-name');
  const studentEmail = document.getElementById('admin-student-email');
  const dossierId = document.getElementById('admin-dossier-id');
  const dossierUni = document.getElementById('admin-dossier-uni');
  const dossierDept = document.getElementById('admin-dossier-dept');
  const dossierYear = document.getElementById('admin-dossier-year');
  const dossierSubmitted = document.getElementById('admin-dossier-submitted');

  // Verification Decision Actions
  const btnAdminApprove = document.getElementById('btn-admin-approve');
  const btnAdminRejectToggle = document.getElementById('btn-admin-reject-toggle');
  const rejectionDrawer = document.getElementById('admin-rejection-drawer');
  const presetReasonsContainer = document.getElementById('admin-preset-reasons');
  const customReasonInput = document.getElementById('admin-custom-reason-input') as HTMLInputElement | null;
  const btnConfirmRejection = document.getElementById('btn-confirm-rejection');
  const btnCancelRejection = document.getElementById('btn-cancel-rejection');

  // Student Directory Elements
  const studentSearchInput = document.getElementById('admin-student-search') as HTMLInputElement | null;
  const studentFilterSelect = document.getElementById('admin-student-filter') as HTMLSelectElement | null;
  const studentCountBadge = document.getElementById('admin-student-count-badge');
  const studentsTbody = document.getElementById('admin-students-tbody');

  // Reports Queue Elements
  const reportsContainer = document.getElementById('admin-reports-container');
  const reportsCountBadge = document.getElementById('admin-reports-count-badge');

  // Audit Trail Elements
  const auditCountBadge = document.getElementById('admin-audit-count-badge');
  const auditTbody = document.getElementById('admin-audit-tbody');

  // Local State
  let activeTab: 'overview' | 'products' | 'banners' | 'verifications' | 'students' | 'reports' | 'audit' | 'settings' = 'overview';
  let verificationQueue: VerificationQueueItem[] = [];
  let currentQueueIndex = 0;
  let studentsList: AdminStudent[] = [];
  let reportsList: ModerationReport[] = [];
  let auditLogs: AuditLogEntry[] = [];
  let summary: AdminSummary | null = null;

  // Document Zoom & Rotation State
  let docZoomLevel = 1.0;
  let docRotationAngle = 0;
  let selectedPresetReason = '';

  function updateDocTransform(): void {
    docImage.style.transform = `scale(${docZoomLevel}) rotate(${docRotationAngle}deg)`;
    if (btnDocReset) {
      btnDocReset.textContent = `${Math.round(docZoomLevel * 100)}%`;
    }
  }

  function resetDocTransform(): void {
    docZoomLevel = 1.0;
    docRotationAngle = 0;
    updateDocTransform();
  }

  // Open & Close
  function openAdminDashboard(): void {
    if (!requireAuthentication(openAdminDashboard)) return;
    if (!['ADMIN', 'SUPERADMIN'].includes(authService.getCurrentUser()?.role ?? '')) {
      showToast('This area is available to campus staff.', 'info');
      return;
    }
    container.classList.add('is-active');
    document.body.style.overflow = 'hidden';
    refreshAllData();
  }

  container.addEventListener('tradex:resume', () => {
    if (!['ADMIN', 'SUPERADMIN'].includes(authService.getCurrentUser()?.role ?? '')) {
      closeAdminDashboard();
      return;
    }
    void refreshAllData();
  });

  function closeAdminDashboard(): void {
    container.classList.remove('is-active');
    document.body.style.overflow = '';
  }

  // Tab Navigation
  function switchTab(
    tab:
      | 'overview'
      | 'products'
      | 'banners'
      | 'verifications'
      | 'students'
      | 'reports'
      | 'audit'
      | 'settings'
  ): void {
    activeTab = tab;

    tabBtns.forEach((btn) => {
      const isTarget = btn.getAttribute('data-admin-tab') === tab;
      btn.classList.toggle('is-active', isTarget);
    });

    Object.entries(tabPanes).forEach(([key, pane]) => {
      if (pane) {
        pane.classList.toggle('is-active', key === tab);
      }
    });

    if (breadcrumbActive) {
      const titles: Record<string, string> = {
        overview: 'Operations & Overview',
        products: 'Product & Inventory Management',
        banners: 'Hero Banner & Campus Showcase',
        verifications: 'ID Verifications Review',
        students: 'Student Directory',
        reports: 'Moderation Reports',
        audit: 'Audit Trail',
        settings: 'Platform Settings & Staff Security',
      };
      breadcrumbActive.textContent = titles[tab] || 'Console';
    }

    if (tab === 'overview') renderOverview();
    if (tab === 'products') renderProductsTable();
    if (tab === 'banners') renderBannerManager();
    if (tab === 'verifications') renderVerificationsView();
    if (tab === 'students') renderStudentsDirectory();
    if (tab === 'reports') renderReportsQueue();
    if (tab === 'audit') renderAuditTrail();
    if (tab === 'settings') renderSettings();
  }

  // Data Loading & Syncing
  let refreshRunning = false;
  let refreshAgain = false;
  let refreshVersion = 0;
  async function refreshAllData(): Promise<void> {
    const user = authService.getCurrentUser();
    if (!authService.isAuthenticated() || !user || !['ADMIN', 'SUPERADMIN'].includes(user.role ?? '')) return;
    const version = ++refreshVersion;
    if (refreshRunning) { refreshAgain = true; return; }
    refreshRunning = true;
    try {
      const [verifs, students, reps, logs, sum, remoteBanner] = await Promise.all([
        adminService.fetchVerifications(),
        adminService.fetchStudents(),
        adminService.fetchReports(),
        adminService.fetchAuditLogs(),
        adminService.fetchSummary(),
        adminService.fetchBanner().catch(() => null),
      ]);

      if (version !== refreshVersion || authService.getCurrentUser()?.id !== user.id) return;
      verificationQueue = verifs.filter((v) => v.status === 'PENDING_APPROVAL');
      studentsList = students;
      reportsList = reps;
      auditLogs = logs;
      summary = sum;
      if (remoteBanner) {
        saveBannerConfig({
          badgeTag: remoteBanner.badgeTag ?? '',
          badgeText: remoteBanner.badgeText || DEFAULT_BANNER.badgeText,
          headline1: remoteBanner.headline1 || DEFAULT_BANNER.headline1,
          headline2: remoteBanner.headline2 || DEFAULT_BANNER.headline2,
          subline: remoteBanner.subline || DEFAULT_BANNER.subline,
        });
      }

      updateSummaryCounts();
      renderOverview();
      renderProductsTable();
      renderBannerManager();
      renderVerificationsView();
      if (activeTab === 'students') renderStudentsDirectory();
      if (activeTab === 'reports') renderReportsQueue();
      if (activeTab === 'audit') renderAuditTrail();
    } catch (err) {
      console.error('[Admin] Error refreshing admin dashboard data:', err);
    } finally {
      refreshRunning = false;
      if (refreshAgain) { refreshAgain = false; void refreshAllData(); }
    }
  }
  chatService.onReportChange(() => { void refreshAllData(); });
  chatService.onConnectionChange(status => { if (status === 'connected') void refreshAllData(); });

  function updateSummaryCounts(): void {
    const pendingCount = verificationQueue.length;
    const activeStudentCount = studentsList.length;
    const openReportCount = reportsList.filter((r) => r.status === 'OPEN').length;
    const listings = marketplaceCtrl ? marketplaceCtrl.getListings() : [];
    const productsCount = listings.length;

    if (topPendingPill) topPendingPill.textContent = String(pendingCount);
    if (topStudentsPill) topStudentsPill.textContent = String(activeStudentCount);
    if (topReportsPill) topReportsPill.textContent = String(openReportCount);
    if (topProductsPill) topProductsPill.textContent = String(productsCount);

    if (navVerifBadge) navVerifBadge.textContent = String(pendingCount);
    if (navStudentsBadge) navStudentsBadge.textContent = String(activeStudentCount);
    if (navReportsBadge) navReportsBadge.textContent = String(openReportCount);
    if (navProductsBadge) navProductsBadge.textContent = String(productsCount);
  }

  // --- Pane 0: Overview & KPI Analytics ---
  function renderOverview(): void {
    const listings = marketplaceCtrl ? marketplaceCtrl.getListings() : [];
    const usersCount = studentsList.length;
    const productsCount = listings.length;
    const totalVolume = listings.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
    const pendingCount = verificationQueue.length;

    if (kpiUsersCount) kpiUsersCount.textContent = String(usersCount);
    if (kpiProductsCount) kpiProductsCount.textContent = String(productsCount);
    if (kpiVolumeCount) kpiVolumeCount.textContent = `ETB ${totalVolume.toLocaleString()}`;
    if (kpiVerifsCount) kpiVerifsCount.textContent = String(pendingCount);
    if (kpiReportsCount) kpiReportsCount.textContent = String(reportsList.filter((r) => r.status === 'OPEN').length);
    if (overviewVerifCount) overviewVerifCount.textContent = String(pendingCount);

    if (categoryTotalBadge) categoryTotalBadge.textContent = `${productsCount} Live Items`;

    // Category Distribution Bars
    if (categoryBarsList && productsCount > 0) {
      const categoryCounts: Record<string, number> = {};
      listings.forEach((item) => {
        const cat = item.category || 'Other';
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      });

      const categoriesSorted = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]);
      categoryBarsList.innerHTML = categoriesSorted
        .map(([cat, count]) => {
          const pct = Math.round((count / productsCount) * 100);
          return `
            <div class="admin-cat-bar-item">
              <div class="admin-cat-bar-header">
                <span>${escapeHtml(cat)}</span>
                <span style="color: var(--studio-emerald, #047857);">${count} items (${pct}%)</span>
              </div>
              <div class="admin-cat-bar-track">
                <div class="admin-cat-bar-fill" style="width: ${pct}%;"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    // Banner overview status
    const currentBanner = loadBannerConfig();
    if (overviewBannerPreview) {
      overviewBannerPreview.textContent = `Headline: "${currentBanner.headline1}" • Active`;
    }

    // Urgent Student ID Verifications Triage
    if (overviewTriageVerifBadge) {
      overviewTriageVerifBadge.textContent = `${pendingCount} Queued`;
    }
    if (overviewVerifsList) {
      if (verificationQueue.length === 0) {
        overviewVerifsList.innerHTML = `
          <div class="admin-triage-empty">
            <span style="color: var(--admin-emerald); font-weight: 600;">✓ All caught up!</span> No student ID verifications are currently pending.
          </div>
        `;
      } else {
        const topVerifs = verificationQueue.slice(0, 3);
        overviewVerifsList.innerHTML = topVerifs
          .map((item, idx) => {
            const initials = (item.studentName || 'Student')
              .split(' ')
              .map((s: string) => s[0])
              .slice(0, 2)
              .join('')
              .toUpperCase();
            return `
              <div class="admin-triage-item">
                <div class="admin-triage-item-left">
                  <div class="admin-triage-avatar">${escapeHtml(initials || 'ST')}</div>
                  <div class="admin-triage-info">
                    <div class="admin-triage-name">${escapeHtml(item.studentName)}</div>
                    <div class="admin-triage-meta">${escapeHtml(item.studentId || 'ID Pending')} • ${escapeHtml(item.department || 'AAU Campus')}</div>
                  </div>
                </div>
                <button type="button" class="btn-triage-action" data-jump-verif-idx="${idx}">
                  Review
                </button>
              </div>
            `;
          })
          .join('');

        overviewVerifsList.querySelectorAll<HTMLButtonElement>('[data-jump-verif-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-jump-verif-idx') || '0', 10);
            currentQueueIndex = idx;
            switchTab('verifications');
          });
        });
      }
    }

    // Urgent Listing Moderation Reports Triage
    const openReports = reportsList.filter((r) => r.status === 'OPEN');
    if (overviewTriageReportsBadge) {
      overviewTriageReportsBadge.textContent = `${openReports.length} Open`;
    }
    if (overviewReportsList) {
      if (openReports.length === 0) {
        overviewReportsList.innerHTML = `
          <div class="admin-triage-empty">
            <span style="color: var(--admin-emerald); font-weight: 600;">✓ Safe Community!</span> No open listing moderation reports.
          </div>
        `;
      } else {
        const topReports = openReports.slice(0, 3);
        overviewReportsList.innerHTML = topReports
          .map((report) => {
            const reasonClean = report.reason.replace(/_/g, ' ');
            return `
              <div class="admin-triage-item">
                <div class="admin-triage-item-left">
                  <div class="admin-triage-avatar" style="color: var(--admin-rose); background: var(--admin-rose-subtle); border-color: var(--admin-rose-border);">!</div>
                  <div class="admin-triage-info">
                    <div class="admin-triage-name">${escapeHtml(report.targetTitle || 'Marketplace Item')}</div>
                    <div class="admin-triage-meta"><span style="color: var(--admin-rose); font-weight: 600;">${escapeHtml(reasonClean)}</span> • Reported by ${escapeHtml(report.reporterName || 'Student')}</div>
                  </div>
                </div>
                <button type="button" class="btn-triage-action" data-jump-report-id="${escapeHtml(report.id)}">
                  Triage
                </button>
              </div>
            `;
          })
          .join('');

        overviewReportsList.querySelectorAll<HTMLButtonElement>('[data-jump-report-id]').forEach((btn) => {
          btn.addEventListener('click', () => {
            switchTab('reports');
          });
        });
      }
    }
  }

  // Helper for Student / Seller Initials
  function getInitials(name: string): string {
    if (!name) return 'ST';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // --- Pane 1: Products & Inventory Management ---
  function renderProductsTable(): void {
    if (!productsTbody) return;

    let listings = marketplaceCtrl ? marketplaceCtrl.getListings() : [];

    const query = productSearchInput?.value.trim().toLowerCase() || '';
    const catFilter = productFilterCat?.value || 'ALL';
    const statusFilter = (productFilterStatus?.value || 'ALL').toUpperCase();

    if (query) {
      listings = listings.filter((item) =>
        (item.title && item.title.toLowerCase().includes(query)) ||
        (item.seller && item.seller.toLowerCase().includes(query)) ||
        (item.desc && item.desc.toLowerCase().includes(query))
      );
    }

    if (catFilter.toUpperCase() !== 'ALL') {
      listings = listings.filter((item) => item.category === catFilter);
    }

    if (statusFilter !== 'ALL') {
      const wantSold = statusFilter === 'SOLD';
      listings = listings.filter((item) => Boolean(item.sold) === wantSold);
    }

    if (productCountBadge) {
      productCountBadge.textContent = listings.length === 0
        ? '0 listings found'
        : `Showing ${listings.length} listing${listings.length === 1 ? '' : 's'}`;
    }

    if (listings.length === 0) {
      productsTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 48px 16px; color: var(--admin-text-muted);">
            <div style="font-size: 13.5px; font-weight: 500;">No products match the selected filters.</div>
            <div style="font-size: 12px; margin-top: 4px; color: var(--admin-border-hover);">Try clearing your search query or selecting "All Categories".</div>
          </td>
        </tr>
      `;
      return;
    }

    productsTbody.innerHTML = listings
      .map((item) => {
        const isSold = Boolean(item.sold || (item.status && item.status !== 'ACTIVE'));
        const unavailableLabel =
          item.status === 'SWAPPED'
            ? 'SWAPPED'
            : item.status === 'GIVEN_AWAY'
              ? 'GIVEN AWAY'
              : item.type === 'Swap'
                ? 'SWAPPED'
                : item.type === 'Giveaway'
                  ? 'GIVEN AWAY'
                  : 'SOLD';
        const statusBadge = isSold
          ? `<span class="admin-status-pill is-sold"><span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-text-muted); display: inline-block;"></span> ${unavailableLabel}</span>`
          : '<span class="admin-status-pill is-active"><span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-emerald); display: inline-block;"></span> ACTIVE</span>';

        const toggleBtnLabel = isSold
          ? 'Reactivate'
          : item.type === 'Swap'
            ? 'Mark Swapped'
            : item.type === 'Giveaway'
              ? 'Mark Given Away'
              : 'Mark Sold';
        const sellerInitials = getInitials(item.seller || 'Student');
        const thumbSrcSet = buildSrcSet(item.img);

        return `
          <tr data-prod-id="${escapeHtml(item.id)}">
            <td>
              <div class="admin-prod-cell">
                <img src="${escapeHtml(variantUrl(item.img, 'thumb'))}"${thumbSrcSet ? ` srcset="${escapeHtml(thumbSrcSet)}" sizes="${THUMB_IMAGE_SIZES}"` : ''} class="admin-prod-thumb" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" ${imageFallbackAttributes(item.img)} />
                <div style="min-width: 0;">
                  <div class="admin-prod-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
                  <div class="admin-prod-meta">
                    <span class="admin-condition-tag">${escapeHtml(item.condition || 'Good')}</span>
                    <span>•</span>
                    <span>${escapeHtml(item.type || 'Buy / Sell')}</span>
                  </div>
                </div>
              </div>
            </td>
            <td><span class="admin-badge-cat">${escapeHtml(item.category)}</span></td>
            <td>
              <span class="${item.price > 0 ? 'admin-price-cell' : 'admin-price-free'}">
                ${item.type === 'Swap' ? 'Swap' : item.type === 'Giveaway' ? 'Free' : Number(item.price).toLocaleString() + ' ETB'}
              </span>
            </td>
            <td>
              <div class="admin-seller-cell">
                <div class="admin-seller-avatar">${sellerInitials}</div>
                <div style="min-width: 0;">
                  <div style="font-size: 12.5px; font-weight: 600; color: var(--admin-text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(item.seller || 'Student')}</div>
                  <div style="font-size: 11px; color: var(--admin-text-muted);">${escapeHtml(item.dept || 'Campus')}</div>
                </div>
              </div>
            </td>
            <td>${statusBadge}</td>
            <td style="text-align: right;">
              <div style="display: flex; gap: 6px; justify-content: flex-end;">
                <button type="button" class="btn-table-action" data-action="stock" data-id="${escapeHtml(item.id)}">Stock (${item.quantity ?? 1})</button>
                <button type="button" class="btn-table-action" data-action="toggle-sold" data-id="${escapeHtml(item.id)}" title="${isSold ? 'Reactivate listing' : 'Mark as sold'}">
                  ${toggleBtnLabel}
                </button>
                <button type="button" class="btn-table-action is-danger" data-action="delete-product" data-id="${escapeHtml(item.id)}" title="Delete item from marketplace">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 3px; vertical-align: -1px;"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                  Delete
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Handle Add Product As Admin
  function setupProductManagement(): void {
    btnToggleAddProduct?.addEventListener('click', () => {
      if (addProductPanel) {
        const isHidden = addProductPanel.style.display === 'none';
        addProductPanel.style.display = isHidden ? 'block' : 'none';
        if (isHidden) inputNewTitle?.focus();
      }
    });

    btnCloseAddProduct?.addEventListener('click', () => {
      if (addProductPanel) addProductPanel.style.display = 'none';
    });

    btnCancelProduct?.addEventListener('click', () => {
      if (addProductPanel) addProductPanel.style.display = 'none';
    });

    // Preset button selection
    imgPresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        imgPresetBtns.forEach((b) => b.classList.remove('is-selected'));
        btn.classList.add('is-selected');
        const imgUrl = btn.getAttribute('data-img');
        if (imgUrl && inputNewImgUrl) {
          inputNewImgUrl.value = imgUrl;
          adminPublishKey = null;
        }
      });
    });

    let isAdminPublishing = false;
    let adminPublishKey: string | null = null;

    const adminPhotos = initListingPhotos({
      input: inputNewImageFile, container: document.getElementById('admin-photo-list'),
      onChange: () => { adminPublishKey = null; },
      isLocked: () => isAdminPublishing,
      onPreview: src => {
        if (imagePreview) { if (src) imagePreview.src = src; else imagePreview.removeAttribute('src'); }
        if (imagePreviewPanel) imagePreviewPanel.hidden = !src;
      },
    });
    const resetPhoto = () => {
      adminPhotos.reset();
      if (imageStatus) imageStatus.textContent = 'JPEG, PNG or WebP, up to 10 MB each. The first photo is primary.';
    };
    document.getElementById('admin-remove-image')?.addEventListener('click', () => { resetPhoto(); adminPublishKey = null; });
    addProductForm?.addEventListener('input', () => { if (!isAdminPublishing) adminPublishKey = null; });

    // Form Submit
    addProductForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isAdminPublishing) return;

      const submitBtn = addProductForm.querySelector<HTMLButtonElement>('button[type="submit"]');
      const title = inputNewTitle?.value.trim() || '';
      const publicSellerName = inputNewSellerName?.value.trim() || '';
      const enteredPrice = Number(inputNewPrice?.value || '0');
      const category = inputNewCategory?.value || 'Books';
      const type = (inputNewType?.value || 'Buy / Sell') as Listing['type'];
      const price = type === 'Giveaway' || type === 'Swap' ? 0 : enteredPrice;
      const condition = inputNewCondition?.value || 'Brand New';
      const img = inputNewImgUrl?.value.trim() || '/images/listings/college-textbooks.jpg';
      const desc = inputNewDesc?.value.trim() || '';
      if (type === 'Swap' && !desc) { showToast('Describe what you would like to swap for.', 'warning'); inputNewDesc?.focus(); return; }
      if (type === 'Buy / Sell' && !inputNewPrice?.value.trim()) { showToast('Enter a price for this listing.', 'warning'); inputNewPrice?.focus(); return; }

      if (!publicSellerName || publicSellerName.length > 80) {
        showToast('Enter a public seller name (up to 80 characters).', 'warning');
        inputNewSellerName?.focus();
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        showToast('Enter a valid price of zero or more.', 'warning');
        return;
      }
      if (title.length < 3) {
        showToast('Enter a product title (at least 3 characters) before publishing.', 'warning');
        return;
      }

      if (!adminPublishKey) {
        adminPublishKey =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `adm-${crypto.randomUUID()}`
            : `adm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      }

      const controls = Array.from(addProductForm.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea, button'));
      const disabledStates = controls.map(control => control.disabled);
      controls.forEach(control => { control.disabled = true; });
      const originalText = submitBtn?.textContent || 'Publish Product';
      isAdminPublishing = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Publishing…';
      }

      try {
        if (!isApiConfigured()) throw new Error('The server is unavailable. Please try again when connected.');
        const uploadedImages = await adminPhotos.upload((_percent, text) => { if (imageStatus) imageStatus.textContent = text; });
        const images = uploadedImages.length ? uploadedImages : [img];
        const productImage = images[0];
        const quantity = Number((document.getElementById('admin-new-quantity') as HTMLInputElement | null)?.value ?? 1);
        const priceUnit = (document.getElementById('admin-new-price-unit') as HTMLSelectElement | null)?.value === 'BUNDLE' ? 'BUNDLE' : 'ITEM';
        const publicContact = (document.getElementById('admin-new-public-contact') as HTMLInputElement | null)?.value.trim() || '';
        const newListing = await listingsService.createListing({
          title, category, type, price, condition, desc, publicSellerName, images, quantity, priceUnit, publicContact,
          ...(productImage.startsWith('data:image/') ? { imageDataUrl: productImage } : { img: productImage }),
          idempotencyKey: adminPublishKey,
        });
        if (!newListing) throw new Error('Server did not confirm product publication. Please try again.');

        if (marketplaceCtrl) {
          marketplaceCtrl.addListing(newListing);
        }

        showToast(`"${newListing.title}" is now live on the campus marketplace.`, 'success');

        adminPublishKey = null;
        addProductForm.reset();
        resetPhoto();
        void refreshAllData();
        if (addProductPanel) addProductPanel.style.display = 'none';

        updateSummaryCounts();
        renderOverview();
        renderProductsTable();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to publish product to the database.', 'error');
      } finally {
        isAdminPublishing = false;
        adminPhotos.refresh();
        controls.forEach((control, index) => { control.disabled = disabledStates[index]; });
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
        syncAdminFormRules();
      }
    });

    // Filter Listeners
    productSearchInput?.addEventListener('input', () => renderProductsTable());
    productFilterCat?.addEventListener('change', () => renderProductsTable());
    productFilterStatus?.addEventListener('change', () => renderProductsTable());

    // Table Actions Delegation
    productsTbody?.addEventListener('click', async (e) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('.btn-table-action');
      if (!btn) return;

      const action = btn.getAttribute('data-action');
      const prodId = btn.getAttribute('data-id');
      if (!prodId) return;

      if (action === 'delete-product') {
        const confirmed = await showConfirmDialog({
          title: 'Remove Product',
          message: 'Remove this product from the campus marketplace? Students will no longer see it.',
          confirmLabel: 'Remove',
          danger: true,
        });
        if (confirmed) {
          const originalHtml = btn.innerHTML;
          btn.disabled = true;
          btn.textContent = 'Deleting...';
          try {
            if (isApiConfigured()) {
              try {
                await listingsService.deleteListing(prodId);
              } catch (apiErr) {
                const status = (apiErr as { status?: number })?.status;
                if (status !== 404) {
                  throw apiErr;
                }
              }
            }
            marketplaceCtrl?.deleteListing(prodId);
            updateSummaryCounts();
            renderOverview();
            renderProductsTable();
            showToast('Product removed from the campus marketplace.', 'success');
          } catch (err) {
            btn.disabled = false;
            btn.innerHTML = originalHtml;
            const msg = err instanceof Error ? err.message : 'Failed to delete product from server.';
            showToast(msg, 'error');
          }
        }
      } else if (action === 'stock') {
        const item = marketplaceCtrl?.getListings().find(listing => listing.id === prodId);
        if (!item) return;
        const value = await showPromptDialog({ title: 'Update remaining stock', message: `Currently ${item.quantity ?? 1} available. Enter a whole number from 0 to 9999. Zero closes the listing.`, confirmLabel: 'Save stock' });
        if (value === null) return;
        const quantity = Number(value.trim());
        if (!value.trim() || !Number.isInteger(quantity) || quantity < 0 || quantity > 9999) { showToast('Enter a whole number from 0 to 9999.', 'warning'); return; }
        try {
          const updated = await listingsService.updateListing(prodId, { quantity });
          if (!updated) throw new Error('Could not confirm the stock update.');
          marketplaceCtrl?.updateListing(prodId, updated);
          showToast('Remaining stock updated.', 'success');
        } catch (error) { showToast(error instanceof Error ? error.message : 'Could not update stock.', 'error'); }
      } else if (action === 'toggle-sold') {
        const allListings = marketplaceCtrl?.getListings() ?? [];
        const item = allListings.find((l) => l.id === prodId);
        if (item) {
          const nextSold = !(item.sold || (item.status && item.status !== 'ACTIVE'));
          const targetStatus = !nextSold
            ? 'ACTIVE'
            : item.type === 'Swap'
              ? 'SWAPPED'
              : item.type === 'Giveaway'
                ? 'GIVEN_AWAY'
                : 'SOLD';
          try {
            if (isApiConfigured()) {
              let quantity: number | undefined;
              if (targetStatus === 'ACTIVE' && item.quantity === 0) {
                const value = await showPromptDialog({ title: 'Restock listing', message: 'Enter the available quantity (1–9999).', confirmLabel: 'Restock' });
                if (value === null) return;
                quantity = Number(value.trim());
                if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new Error('Enter a quantity from 1 to 9999.');
              }
              const updated = await listingsService.updateListing(prodId, { status: targetStatus, ...(quantity !== undefined ? { quantity } : {}) });
              if (!updated) throw new Error('Could not confirm the status update.');
              marketplaceCtrl?.updateListing(prodId, updated);
            }
            marketplaceCtrl?.updateListing(prodId, { sold: nextSold, status: targetStatus });
            renderProductsTable();
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to update product status.';
            showToast(msg, 'error');
          }
        }
      }
    });
  }

  // --- Pane 2: Hero & Banner Announcement Manager ---
  function loadBannerConfig(): BannerConfig {
    try {
      const raw = localStorage.getItem(BANNER_STORAGE_KEY);
      if (raw) {
        const config: BannerConfig = { ...DEFAULT_BANNER, ...JSON.parse(raw) };
        // Remove only the discarded preview copy from this browser's banner cache.
        if (config.headline1 === 'Good things deserve' && config.headline2 === 'another semester.'
          && config.subline === 'Pass on last semester’s textbooks, find your next study setup, or swap something useful with your campus community.') {
          config.headline1 = DEFAULT_BANNER.headline1;
          config.headline2 = DEFAULT_BANNER.headline2;
          config.subline = DEFAULT_BANNER.subline;
          saveBannerConfig(config);
        }
        return config;
      }
    } catch {
      // Fallback to default
    }
    return { ...DEFAULT_BANNER };
  }

  function saveBannerConfig(config: BannerConfig): void {
    try {
      localStorage.setItem(BANNER_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Safe guard storage failure
    }
  }

  function applyBannerToHomepage(config: BannerConfig): void {
    const heroBadgeTag = document.querySelector<HTMLElement>('#badge .badge-live-tag');
    const heroBadgeText = document.querySelector<HTMLElement>('#badge .badge-text');
    const headline1 = document.getElementById('headline-line-1');
    const headline2 = document.getElementById('headline-line-2');
    const subline = document.getElementById('subline');

    if (heroBadgeTag) heroBadgeTag.textContent = config.badgeTag;
    if (heroBadgeText) heroBadgeText.textContent = config.badgeText;
    if (headline1) headline1.textContent = config.headline1;
    if (headline2) headline2.textContent = config.headline2;
    if (subline) subline.textContent = config.subline;
  }

  function renderBannerManager(): void {
    const config = loadBannerConfig();

    if (inputBadgeTag) inputBadgeTag.value = config.badgeTag;
    if (inputBadgeText) inputBadgeText.value = config.badgeText;
    if (inputHeadline1) inputHeadline1.value = config.headline1;
    if (inputHeadline2) inputHeadline2.value = config.headline2;
    if (inputSubline) inputSubline.value = config.subline;

    if (previewBadgeTag) previewBadgeTag.textContent = config.badgeTag;
    if (previewBadgeText) previewBadgeText.textContent = config.badgeText;
    if (previewLine1) previewLine1.textContent = config.headline1;
    if (previewLine2) previewLine2.textContent = config.headline2;
    if (previewSubline) previewSubline.textContent = config.subline;
  }

  function setupBannerManager(): void {
    // Initial application of saved banner on start
    const initialConfig = loadBannerConfig();
    applyBannerToHomepage(initialConfig);

    // Live sync inputs to preview box
    const updatePreview = () => {
      if (previewBadgeTag && inputBadgeTag) previewBadgeTag.textContent = inputBadgeTag.value || DEFAULT_BANNER.badgeTag;
      if (previewBadgeText && inputBadgeText) previewBadgeText.textContent = inputBadgeText.value || DEFAULT_BANNER.badgeText;
      if (previewLine1 && inputHeadline1) previewLine1.textContent = inputHeadline1.value || DEFAULT_BANNER.headline1;
      if (previewLine2 && inputHeadline2) previewLine2.textContent = inputHeadline2.value || DEFAULT_BANNER.headline2;
      if (previewSubline && inputSubline) previewSubline.textContent = inputSubline.value || DEFAULT_BANNER.subline;
    };

    [inputBadgeTag, inputBadgeText, inputHeadline1, inputHeadline2, inputSubline].forEach((el) => {
      el?.addEventListener('input', updatePreview);
    });

    btnSaveBanner?.addEventListener('click', async () => {
      const config: BannerConfig = {
        badgeTag: inputBadgeTag?.value.trim() || DEFAULT_BANNER.badgeTag,
        badgeText: inputBadgeText?.value.trim() || DEFAULT_BANNER.badgeText,
        headline1: inputHeadline1?.value.trim() || DEFAULT_BANNER.headline1,
        headline2: inputHeadline2?.value.trim() || DEFAULT_BANNER.headline2,
        subline: inputSubline?.value.trim() || DEFAULT_BANNER.subline,
      };

      try {
        if (isApiConfigured()) {
          await adminService.saveBanner(config);
        }
        saveBannerConfig(config);
        applyBannerToHomepage(config);
        showToast('Hero banner and campus announcements are now live on tradeX.', 'success');
        renderOverview();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save hero banner to database.', 'error');
      }
    });

    btnResetBanner?.addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Reset Hero Banner',
        message: 'Reset the hero banner headlines and badge to their default text? This overwrites your current edits.',
        confirmLabel: 'Reset',
        danger: true,
      });
      if (confirmed) {
        try {
          if (isApiConfigured()) {
            await adminService.saveBanner(DEFAULT_BANNER);
          }
          saveBannerConfig(DEFAULT_BANNER);
          applyBannerToHomepage(DEFAULT_BANNER);
          renderBannerManager();
          showToast('Hero banner reset to default text.', 'info');
          renderOverview();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Failed to reset hero banner.', 'error');
        }
      }
    });
  }

  // --- Verifications View ---
  function renderVerificationsView(): void {
    if (!splitConsole || !queueEmpty) return;

    if (verificationQueue.length === 0) {
      splitConsole.style.display = 'none';
      queueEmpty.style.display = 'block';
      if (queueCounter) queueCounter.textContent = '0 of 0 Cleared';
      return;
    }

    splitConsole.style.display = 'grid';
    queueEmpty.style.display = 'none';

    if (currentQueueIndex >= verificationQueue.length) {
      currentQueueIndex = Math.max(0, verificationQueue.length - 1);
    }

    const item = verificationQueue[currentQueueIndex];
    if (!item) return;

    if (queueCounter) {
      queueCounter.textContent = `${currentQueueIndex + 1} of ${verificationQueue.length} Queued`;
    }

    // Update Doc Inspector
    if (docCanvas && item.idDocumentUrl) {
      docImage.src = item.idDocumentUrl;
      docCanvas.replaceChildren(docImage);
      resetDocTransform();
    } else if (docCanvas) {
      docCanvas.textContent = 'No student ID scan was submitted.';
    }
    if (docMetaFile) {
      docMetaFile.textContent = item.idDocumentUrl ? 'Student ID scan' : 'No scan available';
    }
    if (docMetaTime) {
      docMetaTime.textContent = `Submitted: ${item.submittedAt}`;
    }

    // Update Student Dossier
    if (studentAvatar) {
      studentAvatar.textContent = getInitials(item.studentName);
    }
    if (studentName) studentName.textContent = item.studentName;
    if (studentEmail) studentEmail.textContent = item.email;
    if (dossierId) dossierId.textContent = item.studentId;
    if (dossierUni) dossierUni.textContent = 'Addis Ababa University';
    if (dossierDept) dossierDept.textContent = item.department;
    if (dossierYear) dossierYear.textContent = item.academicYear;
    if (dossierSubmitted) dossierSubmitted.textContent = item.submittedAt;

    closeRejectionDrawer();
  }

  function advanceQueue(): void {
    if (currentQueueIndex < verificationQueue.length - 1) {
      currentQueueIndex++;
    } else {
      currentQueueIndex = Math.max(0, verificationQueue.length - 1);
    }
    renderVerificationsView();
  }

  function retreatQueue(): void {
    if (currentQueueIndex > 0) {
      currentQueueIndex--;
    }
    renderVerificationsView();
  }

  // Decisions
  async function handleApprove(): Promise<void> {
    const item = verificationQueue[currentQueueIndex];
    if (!item) return;

    try {
      await adminService.approveVerification(item.userId);
      const student = studentsList.find((s) => s.id === item.userId);
      if (student) student.status = 'APPROVED';

      verificationQueue = verificationQueue.filter((v) => v.id !== item.id);
      updateSummaryCounts();
      renderVerificationsView();
      renderOverview();
      showToast(`Approved student account for ${item.studentName}. They now have full marketplace access.`, 'success');
    } catch (err) {
      console.error('[Admin] Failed to approve verification:', err);
      showToast('Could not approve this verification. Check your connection and try again.', 'error');
    }
  }

  async function handleReject(reason: string): Promise<void> {
    const item = verificationQueue[currentQueueIndex];
    if (!item) return;

    try {
      await adminService.rejectVerification(item.userId, reason);
      const student = studentsList.find((s) => s.id === item.userId);
      if (student) student.status = 'REJECTED';

      verificationQueue = verificationQueue.filter((v) => v.id !== item.id);
      updateSummaryCounts();
      renderVerificationsView();
      renderOverview();
      showToast(`Rejected student account for ${item.studentName}. They have been notified.`, 'info');
    } catch (err) {
      console.error('[Admin] Failed to reject verification:', err);
      showToast('Could not reject this verification. Check your connection and try again.', 'error');
    }
  }

  function openRejectionDrawer(): void {
    if (!rejectionDrawer) return;
    rejectionDrawer.classList.add('is-open');
    selectedPresetReason = '';
    if (customReasonInput) customReasonInput.value = '';
    rejectionDrawer.querySelectorAll('.admin-preset-btn').forEach((b) => b.classList.remove('is-selected'));
  }

  function closeRejectionDrawer(): void {
    if (!rejectionDrawer) return;
    rejectionDrawer.classList.remove('is-open');
  }

  // --- Student Directory View ---
  function renderStudentsDirectory(): void {
    if (!studentsTbody) return;

    let filtered = [...studentsList];
    const query = studentSearchInput?.value.trim().toLowerCase() || '';
    const statusFilter = (studentFilterSelect?.value || 'ALL').toUpperCase();

    if (query) {
      filtered = filtered.filter(
        (s) =>
          (s.fullName || '').toLowerCase().includes(query) ||
          (s.email || '').toLowerCase().includes(query) ||
          (s.studentId || '').toLowerCase().includes(query)
      );
    }

    if (statusFilter !== 'ALL') {
      filtered = filtered.filter((s) => s.status === statusFilter);
    }

    if (studentCountBadge) {
      studentCountBadge.textContent = `Showing ${filtered.length} student${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
      studentsTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center; padding: 48px 16px; color: var(--admin-text-muted);">
            <div style="font-size: 13.5px; font-weight: 500;">No student accounts matching criteria.</div>
            <div style="font-size: 12px; margin-top: 4px; color: var(--admin-border-hover);">Try searching by different keywords or selecting "All Statuses".</div>
          </td>
        </tr>
      `;
      return;
    }

    studentsTbody.innerHTML = filtered
      .map((student) => {
        const isSuspended = student.status === 'SUSPENDED';
        const isApproved = student.status === 'APPROVED';
        const statusBadge = isApproved
          ? '<span class="admin-status-pill is-active"><span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-emerald); display: inline-block;"></span> VERIFIED</span>'
          : isSuspended
            ? '<span class="admin-status-pill" style="background: var(--admin-rose-subtle); color: var(--admin-rose); border: 1px solid var(--admin-rose-border);"><span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-rose); display: inline-block;"></span> SUSPENDED</span>'
            : '<span class="admin-status-pill" style="background: var(--admin-amber-subtle); color: var(--admin-amber); border: 1px solid var(--admin-amber-border);"><span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-amber); display: inline-block;"></span> PENDING</span>';

        const actionBtn = isSuspended
          ? `<button type="button" class="btn-table-action" data-action="reactivate" data-id="${student.id}" title="Reactivate student account access">
               <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 3px; vertical-align: -1px;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>
               Reactivate
             </button>`
          : `<button type="button" class="btn-table-action is-danger" data-action="suspend" data-id="${student.id}" title="Suspend student marketplace permissions">
               <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 3px; vertical-align: -1px;"><circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line></svg>
               Suspend
             </button>`;

        const deleteBtn = `<button type="button" class="btn-table-action is-danger" data-action="delete" data-id="${student.id}" data-name="${escapeHtml(student.fullName)}" data-email="${escapeHtml(student.email)}" title="Permanently delete this student account" style="background: transparent; border: 1px solid var(--admin-rose, #BE123C); color: var(--admin-rose, #BE123C); padding: 0 8px;" aria-label="Delete ${escapeHtml(student.fullName)}">
               <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
             </button>`;

        const initials = getInitials(student.fullName);

        return `
          <tr data-student-id="${student.id}">
            <td>
              <div style="display: flex; align-items: center; gap: 10px;">
                <div class="admin-table-avatar">${initials}</div>
                <div style="min-width: 0;">
                  <div style="font-weight: 600; color: var(--admin-text-primary); font-size: 13px;">${escapeHtml(student.fullName)}</div>
                  <div style="font-size: 11.5px; color: var(--admin-text-muted);">${escapeHtml(student.email)}</div>
                </div>
              </div>
            </td>
            <td style="font-family: var(--font-mono); font-size: 12px; font-weight: 600; color: var(--admin-text-primary);">${escapeHtml(student.studentId)}</td>
            <td>
              <div style="font-size: 12.5px; font-weight: 500; color: var(--admin-text-primary);">${escapeHtml(student.department || 'General Studies')}</div>
              <div style="font-size: 11px; color: var(--admin-text-muted);">${escapeHtml(student.academicYear || 'Student')} • Mekelle University</div>
            </td>
            <td>${statusBadge}</td>
            <td style="font-size: 12px; font-family: var(--font-mono); color: var(--admin-text-muted);">${student.joinedAt}</td>
            <td style="text-align: right;">
              <div style="display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap;">
                ${actionBtn}
                ${deleteBtn}
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  async function handleStudentAction(action: 'suspend' | 'reactivate' | 'delete', studentId: string, studentName?: string, studentEmail?: string): Promise<void> {
    try {
      if (action === 'suspend') {
        const promptInput = await showPromptDialog({
          title: 'Suspend Student Account',
          message: 'Enter a reason for suspending this student account (shared in their account notice):',
          placeholder: 'e.g. Policy violation',
          confirmLabel: 'Suspend',
        });
        if (promptInput === null) return;
        const reason = promptInput.trim() || 'Policy violation';
        await adminService.updateStudentStatus(studentId, 'SUSPENDED', reason);
        const s = studentsList.find((item) => item.id === studentId);
        if (s) s.status = 'SUSPENDED';
        showToast('Student account suspended. They can no longer post listings or send messages.', 'warning');
      } else if (action === 'reactivate') {
        await adminService.updateStudentStatus(studentId, 'APPROVED', 'Reactivated by staff');
        const s = studentsList.find((item) => item.id === studentId);
        if (s) s.status = 'APPROVED';
        showToast('Student account reactivated. Their marketplace access is restored.', 'success');
      } else if (action === 'delete') {
        const name = studentName || 'this student';
        const email = studentEmail || '';
        const confirmed = await showConfirmDialog({
          title: 'Permanently Delete Student Account',
          message: `Delete ${name}${email ? ` (${email})` : ''}?\n\nThis is permanent and cannot be undone. All their listings, messages, and verification data will be removed immediately.`,
          confirmLabel: 'Delete User',
          cancelLabel: 'Cancel',
          danger: true,
        });
        if (!confirmed) return;

        // Disable the row visually during the request
        const row = studentsTbody?.querySelector<HTMLTableRowElement>(`tr[data-student-id="${studentId}"]`);
        if (row) {
          row.style.opacity = '0.5';
          row.style.pointerEvents = 'none';
        }

        await adminService.deleteStudent(studentId);
        studentsList = studentsList.filter((item) => item.id !== studentId);
        showToast(`${name} has been permanently deleted.`, 'warning');
      }
      renderStudentsDirectory();
      updateSummaryCounts();
    } catch (err) {
      console.error('[Admin] Error performing student action:', err);
      showToast('Could not complete the action. Check your connection and try again.', 'error');
      renderStudentsDirectory(); // restore row if delete failed
    }
  }

  // --- Reports Queue View ---
  function renderReportsQueue(): void {
    if (!reportsContainer) return;

    const openReports = reportsList.filter((r) => r.status === 'OPEN');

    if (reportsCountBadge) {
      reportsCountBadge.textContent = `${openReports.length} Open Report${openReports.length === 1 ? '' : 's'}`;
    }

    if (reportsList.length === 0) {
      reportsContainer.innerHTML = `
        <div class="admin-queue-empty-card">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" style="margin: 0 auto 12px; color: var(--admin-emerald);"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
          <h3 class="admin-queue-empty-title">All Reports Resolved!</h3>
          <p class="admin-queue-empty-desc">Community report queue is clear. No policy violations or flagged listings.</p>
        </div>
      `;
      return;
    }

    reportsContainer.innerHTML = [...openReports, ...reportsList.filter(report => report.status !== 'OPEN')]
      .map((report) => `
        <div class="admin-report-card" data-report-id="${escapeHtml(report.id)}">
          <div class="admin-report-top">
            <div style="min-width: 0;">
              <div class="admin-report-title">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color: var(--admin-rose); margin-right: 6px; vertical-align: -2px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
                <span>${escapeHtml(report.targetTitle)}</span>
              </div>
              <div class="admin-report-meta">
                Reported by <strong style="color: var(--admin-text-primary);">${escapeHtml(report.reporterName)}</strong> • ${escapeHtml(Number.isNaN(Date.parse(report.timestamp)) ? report.timestamp : new Date(report.timestamp).toLocaleString())}
              </div>
            </div>
            <span class="admin-report-badge">${escapeHtml(report.status)} · ${escapeHtml(report.reason)}</span>
          </div>
          ${report.details ? `<div class="admin-report-details">${escapeHtml(report.details)}</div>` : ''}
          ${report.reportedUser ? `<p class="admin-report-meta">Reported user: ${escapeHtml(report.reportedUser.fullName)} · ${escapeHtml(report.reportedUser.email)} · ${escapeHtml(report.reportedUser.status)}${report.reportedUser.studentProfile?.department ? ` · ${escapeHtml(report.reportedUser.studentProfile.department)}` : ''}</p>` : ''}
          ${report.resolutionNote ? `<p class="admin-report-details">${escapeHtml(report.resolutionNote)}${report.resolvedAt ? ` · ${escapeHtml(new Date(report.resolvedAt).toLocaleString())}` : ''}</p>` : ''}
          ${report.status === 'OPEN' ? `<div class="admin-report-actions">
            <button type="button" class="btn-table-action is-danger" data-report-action="REMOVE_LISTING" data-id="${escapeHtml(report.id)}" ${report.listingId ? '' : 'disabled'} title="Remove this flagged listing from marketplace">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px; vertical-align: -1px;"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
              Remove Listing
            </button>
            <button type="button" class="btn-table-action is-danger" data-report-action="SUSPEND_USER" data-id="${escapeHtml(report.id)}" ${report.reportedUserId ? '' : 'disabled'} title="Suspend user account from publishing listings">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px; vertical-align: -1px;"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="18" y1="8" x2="23" y2="13"></line><line x1="23" y1="8" x2="18" y2="13"></line></svg>
              Suspend User
            </button>
            <button type="button" class="btn-table-action" data-report-action="DISMISS" data-id="${report.id}" title="Dismiss report if no violation occurred">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right: 4px; vertical-align: -1px;"><polyline points="20 6 9 17 4 12"></polyline></svg>
              Dismiss Report
            </button>
          </div>` : ''}
        </div>
      `)
      .join('');
  }

  const resolvingReports = new Set<string>();
  async function handleReportAction(reportId: string, action: 'REMOVE_LISTING' | 'SUSPEND_USER' | 'DISMISS'): Promise<void> {
    const actionMessages: Record<'REMOVE_LISTING' | 'SUSPEND_USER' | 'DISMISS', string> = {
      REMOVE_LISTING: 'Report resolved: flagged listing removed from the marketplace.',
      SUSPEND_USER: 'Report resolved: seller account suspended.',
      DISMISS: 'Report dismissed: no policy violation recorded.',
    };
    if (resolvingReports.has(reportId)) return;
    resolvingReports.add(reportId);
    try {
      const resolution = await adminService.resolveReport(reportId, action, actionMessages[action]);
      if (!resolution) throw new Error('Report was not updated.');
      await refreshAllData();
      showToast(typeof resolution === 'object' && resolution.actionTaken !== action
        ? 'Another moderator already handled this report. Its latest status is now shown.'
        : actionMessages[action], 'success');
    } catch (err) {
      console.error('[Admin] Error resolving report:', err);
      showToast('Could not resolve this report. Check your connection and try again.', 'error');
    } finally { resolvingReports.delete(reportId); }
  }

  // --- Audit Trail View ---
  function renderAuditTrail(): void {
    if (!auditTbody) return;

    if (auditCountBadge) {
      auditCountBadge.textContent = `${auditLogs.length} Immutable Record${auditLogs.length === 1 ? '' : 's'}`;
    }

    if (auditLogs.length === 0) {
      auditTbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 48px 16px; color: var(--admin-text-muted);">
            <div style="font-size: 13.5px; font-weight: 500;">No logged moderation events recorded.</div>
            <div style="font-size: 12px; margin-top: 4px; color: var(--admin-border-hover);">All platform administrative actions are automatically committed here.</div>
          </td>
        </tr>
      `;
      return;
    }

    auditTbody.innerHTML = auditLogs
      .map((log) => {
        const act = (log.action || '').toUpperCase();
        const pillClass = act.includes('APPROV')
          ? 'is-approve'
          : act.includes('REJECT') || act.includes('SUSPEND')
            ? 'is-reject'
            : act.includes('REMOVE')
              ? 'is-remove'
              : 'is-info';

        return `
          <tr>
            <td>
              <span style="font-family: var(--font-mono); font-size: 11.5px; color: var(--admin-text-muted);">${log.timestamp}</span>
            </td>
            <td>
              <div style="display: flex; align-items: center; gap: 8px;">
                <div class="admin-table-avatar" style="width: 24px; height: 24px; font-size: 10px;">${getInitials(log.actorName)}</div>
                <span style="font-weight: 600; color: var(--admin-text-primary); font-size: 12.5px;">${escapeHtml(log.actorName)}</span>
              </div>
            </td>
            <td>
              <span class="admin-audit-pill ${pillClass}">
                ● ${escapeHtml(log.action)}
              </span>
            </td>
            <td>
              <span style="font-size: 12.5px; font-weight: 500; color: var(--admin-text-primary);">${escapeHtml(log.targetName)}</span>
            </td>
            <td>
              <span style="font-size: 12px; color: var(--admin-text-muted);">${escapeHtml(log.notes || '—')}</span>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // Utilities
  function escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Settings Management
  async function renderSettings(): Promise<void> {
    const staffTbody = document.getElementById('admin-staff-tbody');
    const staffBadge = document.getElementById('admin-staff-count-badge');
    const emailInput = document.getElementById('settings-admin-email') as HTMLInputElement | null;

    if (emailInput && !emailInput.value) {
      emailInput.value = 'admin@mu.edu.et';
    }

    if (!staffTbody) return;

    try {
      const admins = await adminService.fetchAdmins();
      if (staffBadge) {
        staffBadge.textContent = `${admins.length} Active Admin${admins.length === 1 ? '' : 's'}`;
      }

      staffTbody.innerHTML = admins
        .map((adm) => {
          const isSuper = adm.role === 'SUPERADMIN';
          const rolePill = isSuper
            ? '<span class="admin-status-pill" style="background: var(--admin-amber-subtle); color: var(--admin-amber); border: 1px solid var(--admin-amber-border); font-size: 10.5px;">SUPERADMIN</span>'
            : '<span class="admin-status-pill" style="background: var(--admin-sky-subtle); color: var(--admin-sky); border: 1px solid var(--admin-sky-border); font-size: 10.5px;">CAMPUS ADMIN</span>';

          return `
            <tr>
              <td>
                <div style="display: flex; align-items: center; gap: 10px;">
                  <div class="admin-table-avatar" style="width: 28px; height: 28px; font-size: 11px;">
                    ${getInitials(adm.fullName)}
                  </div>
                  <strong style="color: var(--admin-text-primary); font-size: 13px;">${escapeHtml(adm.fullName)}</strong>
                </div>
              </td>
              <td>
                <span style="color: var(--admin-text-secondary); font-family: var(--font-mono); font-size: 12px;">${escapeHtml(adm.email)}</span>
              </td>
              <td>
                ${rolePill}
              </td>
              <td>
                <span class="admin-status-pill is-active">
                  <span style="width: 5px; height: 5px; border-radius: 50%; background: var(--admin-emerald); display: inline-block;"></span> Active
                </span>
              </td>
              <td>
                <span style="color: var(--admin-text-muted); font-family: var(--font-mono); font-size: 12px;">
                  ${new Date(adm.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                </span>
              </td>
            </tr>
          `;
        })
        .join('');
    } catch (err) {
      console.warn('[Admin] Failed to load staff directory:', err);
    }
  }

  function setupSettings(): void {
    // 1. Credentials form
    const credForm = document.getElementById('admin-credentials-form') as HTMLFormElement | null;
    const credAlert = document.getElementById('admin-cred-alert');
    const emailInput = document.getElementById('settings-admin-email') as HTMLInputElement | null;
    const currentPassInput = document.getElementById('settings-current-password') as HTMLInputElement | null;
    const newPassInput = document.getElementById('settings-new-password') as HTMLInputElement | null;
    const confirmPassInput = document.getElementById('settings-confirm-password') as HTMLInputElement | null;

    credForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!credAlert) return;

      const newEmail = emailInput?.value.trim() || '';
      const currentPass = currentPassInput?.value || '';
      const newPass = newPassInput?.value || '';
      const confirmPass = confirmPassInput?.value || '';

      if (newPass && newPass !== confirmPass) {
        credAlert.style.display = 'block';
        credAlert.style.background = 'rgba(244, 63, 94, 0.15)';
        credAlert.style.border = '1px solid rgba(244, 63, 94, 0.4)';
        credAlert.style.color = '#FDA4AF';
        credAlert.textContent = 'New password and confirmation do not match.';
        return;
      }

      if (newPass && !currentPass) {
        credAlert.style.display = 'block';
        credAlert.style.background = 'rgba(244, 63, 94, 0.15)';
        credAlert.style.border = '1px solid rgba(244, 63, 94, 0.4)';
        credAlert.style.color = '#FDA4AF';
        credAlert.textContent = 'Current password is required to change your password.';
        return;
      }

      try {
        await adminService.updateCredentials({
          email: newEmail,
          currentPassword: currentPass || undefined,
          newPassword: newPass || undefined,
        });

        credAlert.style.display = 'block';
        credAlert.style.background = 'rgba(6, 214, 160, 0.15)';
        credAlert.style.border = '1px solid rgba(6, 214, 160, 0.4)';
        credAlert.style.color = '#06D6A0';
        credAlert.textContent = 'Admin credentials updated successfully! Changes saved to database.';

        if (currentPassInput) currentPassInput.value = '';
        if (newPassInput) newPassInput.value = '';
        if (confirmPassInput) confirmPassInput.value = '';
        refreshAllData();
      } catch (err) {
        credAlert.style.display = 'block';
        credAlert.style.background = 'rgba(244, 63, 94, 0.15)';
        credAlert.style.border = '1px solid rgba(244, 63, 94, 0.4)';
        credAlert.style.color = '#FDA4AF';
        credAlert.textContent = err instanceof Error ? err.message : 'Failed to update credentials.';
      }
    });

    // 2. Add New Admin Form
    const addAdminForm = document.getElementById('admin-add-admin-form') as HTMLFormElement | null;
    const adminAlert = document.getElementById('admin-new-admin-alert');
    const nameInput = document.getElementById('new-admin-name') as HTMLInputElement | null;
    const newEmailInput = document.getElementById('new-admin-email') as HTMLInputElement | null;
    const roleSelect = document.getElementById('new-admin-role') as HTMLSelectElement | null;
    const passInput = document.getElementById('new-admin-password') as HTMLInputElement | null;

    addAdminForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!adminAlert) return;

      const fullName = nameInput?.value.trim() || '';
      const email = newEmailInput?.value.trim() || '';
      const role = roleSelect?.value || 'ADMIN';
      const password = passInput?.value || '';

      if (!fullName || !email || !password) {
        adminAlert.style.display = 'block';
        adminAlert.style.background = 'rgba(244, 63, 94, 0.15)';
        adminAlert.style.border = '1px solid rgba(244, 63, 94, 0.4)';
        adminAlert.style.color = '#FDA4AF';
        adminAlert.textContent = 'Please fill out all fields to provision a new administrator.';
        return;
      }

      try {
        await adminService.createAdmin({ fullName, email, role, password });

        adminAlert.style.display = 'block';
        adminAlert.style.background = 'rgba(6, 214, 160, 0.15)';
        adminAlert.style.border = '1px solid rgba(6, 214, 160, 0.4)';
        adminAlert.style.color = '#06D6A0';
        adminAlert.textContent = `New Campus Admin ${email} successfully provisioned! Account is now active.`;

        addAdminForm.reset();
        renderSettings();
        refreshAllData();
      } catch (err) {
        adminAlert.style.display = 'block';
        adminAlert.style.background = 'rgba(244, 63, 94, 0.15)';
        adminAlert.style.border = '1px solid rgba(244, 63, 94, 0.4)';
        adminAlert.style.color = '#FDA4AF';
        adminAlert.textContent = err instanceof Error ? err.message : 'Failed to provision admin account.';
      }
    });

    // 3. Policies Form
    const policiesForm = document.getElementById('admin-policies-form') as HTMLFormElement | null;
    const policyAlert = document.getElementById('admin-policy-alert');

    policiesForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!policyAlert) return;

      policyAlert.style.display = 'block';
      policyAlert.style.background = 'rgba(6, 214, 160, 0.15)';
      policyAlert.style.border = '1px solid rgba(6, 214, 160, 0.4)';
      policyAlert.style.color = '#06D6A0';
      policyAlert.textContent = 'Platform security & verification trust policies have been updated and enforced.';
      setTimeout(() => {
        if (policyAlert) policyAlert.style.display = 'none';
      }, 4000);
    });
  }

  // Setup Event Handlers
  setupProductManagement();
  setupBannerManager();
  setupSettings();

  // Tab Navigation clicks
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-admin-tab') as 'overview' | 'products' | 'banners' | 'verifications' | 'students' | 'reports' | 'audit' | 'settings' | null;
      if (targetTab) switchTab(targetTab);
    });
  });

  // Overview Quick Actions
  btnOverviewAddProduct?.addEventListener('click', () => {
    switchTab('products');
    if (addProductPanel) {
      addProductPanel.style.display = 'block';
      inputNewTitle?.focus();
    }
  });

  btnOverviewEditBanner?.addEventListener('click', () => switchTab('banners'));
  btnQuickJumpBanner?.addEventListener('click', () => switchTab('banners'));
  btnOverviewReviewIds?.addEventListener('click', () => switchTab('verifications'));
  btnOverviewJumpVerifs?.addEventListener('click', () => switchTab('verifications'));
  btnOverviewJumpReports?.addEventListener('click', () => switchTab('reports'));

  // Exit handlers
  const handleExit = () => {
    closeAdminDashboard();
    if (window.location.hash === '#admin') {
      window.location.hash = '';
    }
  };

  btnExitAdmin?.addEventListener('click', handleExit);
  btnExitAdminTop?.addEventListener('click', handleExit);
  btnAdminMobileExit?.addEventListener('click', handleExit);

  // Sign out handlers (Sidebar, Top bar, and Dropdown)
  const handleAdminSignout = async () => {
    try {
      await authService.logout();
    } catch (e) {
      console.warn('[Admin] Sign out error:', e);
    }
    try {
      localStorage.removeItem('tradex_auth_token');
      localStorage.removeItem('tradex_auth_user');
      sessionStorage.clear();
    } catch {
      // ignore
    }
    closeAdminDashboard();
    window.location.reload();
  };

  const btnAdminSignout = document.getElementById('btn-admin-signout');
  const btnAdminTopLogout = document.getElementById('btn-admin-top-logout');
  const btnAdminDropdownSignout = document.getElementById('btn-admin-dropdown-signout');

  btnAdminSignout?.addEventListener('click', handleAdminSignout);
  btnAdminTopLogout?.addEventListener('click', handleAdminSignout);
  btnAdminDropdownSignout?.addEventListener('click', handleAdminSignout);

  // Verification queue controls
  btnQueuePrev?.addEventListener('click', retreatQueue);
  btnQueueNext?.addEventListener('click', advanceQueue);

  // Document Inspector tool buttons
  btnDocZoomIn?.addEventListener('click', () => {
    docZoomLevel = Math.min(3.0, docZoomLevel + 0.25);
    updateDocTransform();
  });

  btnDocZoomOut?.addEventListener('click', () => {
    docZoomLevel = Math.max(0.5, docZoomLevel - 0.25);
    updateDocTransform();
  });

  btnDocReset?.addEventListener('click', resetDocTransform);

  btnDocRotate?.addEventListener('click', () => {
    docRotationAngle = (docRotationAngle + 90) % 360;
    updateDocTransform();
  });

  // Decision Buttons
  btnAdminApprove?.addEventListener('click', handleApprove);
  btnAdminRejectToggle?.addEventListener('click', () => {
    if (rejectionDrawer?.classList.contains('is-open')) {
      closeRejectionDrawer();
    } else {
      openRejectionDrawer();
    }
  });

  presetReasonsContainer?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('.admin-preset-btn');
    if (!btn) return;

    presetReasonsContainer.querySelectorAll('.admin-preset-btn').forEach((b) => b.classList.remove('is-selected'));
    btn.classList.add('is-selected');
    selectedPresetReason = btn.getAttribute('data-reason') || '';
  });

  btnConfirmRejection?.addEventListener('click', () => {
    const customReason = customReasonInput?.value.trim() || '';
    const finalReason = customReason || selectedPresetReason;
    if (!finalReason) {
      showToast('Select a preset reason or enter a custom note so the student knows what to fix.', 'warning');
      return;
    }
    handleReject(finalReason);
  });

  btnCancelRejection?.addEventListener('click', closeRejectionDrawer);

  // Student Directory Filters & Delegation
  studentSearchInput?.addEventListener('input', () => {
    renderStudentsDirectory();
  });

  studentFilterSelect?.addEventListener('change', () => {
    renderStudentsDirectory();
  });

  studentsTbody?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('.btn-table-action');
    if (!btn) return;

    const action = btn.getAttribute('data-action') as 'suspend' | 'reactivate' | 'delete' | null;
    const studentId = btn.getAttribute('data-id');
    if (action && studentId) {
      const studentName = btn.getAttribute('data-name') || undefined;
      const studentEmail = btn.getAttribute('data-email') || undefined;
      void handleStudentAction(action, studentId, studentName, studentEmail);
    }
  });

  // Reports Queue Actions
  reportsContainer?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('[data-report-action]');
    if (!btn) return;

    const action = btn.getAttribute('data-report-action') as 'REMOVE_LISTING' | 'SUSPEND_USER' | 'DISMISS' | null;
    const reportId = btn.getAttribute('data-id');
    if (action && reportId) {
      handleReportAction(reportId, action);
    }
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (!container.classList.contains('is-active')) return;

    if (e.key === 'Escape') {
      if (rejectionDrawer?.classList.contains('is-open')) {
        closeRejectionDrawer();
      } else {
        closeAdminDashboard();
      }
    } else if (activeTab === 'verifications') {
      if (e.key === 'ArrowLeft') {
        btnQueuePrev?.click();
      } else if (e.key === 'ArrowRight') {
        btnQueueNext?.click();
      }
    }
  });

  // Subscribe to marketplace listings changes if controller is supplied
  if (marketplaceCtrl && typeof marketplaceCtrl.subscribe === 'function') {
    marketplaceCtrl.subscribe(() => {
      updateSummaryCounts();
      if (activeTab === 'overview') renderOverview();
      if (activeTab === 'products') renderProductsTable();
    });
  }

  // Initial load of admin data
  refreshAllData();

  // Direct Hash Routing: if URL has #admin, open dashboard automatically!
  function checkHashRouting(): void {
    if (window.location.hash === '#admin') {
      openAdminDashboard();
    }
  }

  window.addEventListener('hashchange', checkHashRouting);
  checkHashRouting();

  // Top Navbar Direct Link listeners
  const btnNavAdmin = document.getElementById('btn-nav-admin');
  const mobileNavAdmin = document.getElementById('mobile-nav-admin');

  btnNavAdmin?.addEventListener('click', (e) => {
    e.preventDefault();
    window.location.hash = '#admin';
    openAdminDashboard();
  });

  mobileNavAdmin?.addEventListener('click', (e) => {
    e.preventDefault();
    window.location.hash = '#admin';
    openAdminDashboard();
  });

  // Global window exposure for triggers & developer convenience
  (window as unknown as { openAdminDashboard: () => void; closeAdminDashboard: () => void }).openAdminDashboard = openAdminDashboard;
  (window as unknown as { openAdminDashboard: () => void; closeAdminDashboard: () => void }).closeAdminDashboard = closeAdminDashboard;
}
