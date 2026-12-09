// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
vi.mock('../../src/config/env', () => ({ isApiConfigured: () => true, ENV: { apiBaseUrl: 'http://localhost:3001/api', requestTimeoutMs: 60000 } }));
import { initAdmin } from '../../src/features/admin';
import { adminService } from '../../src/services/api/admin.service';
import { chatService } from '../../src/services/api/chat.service';
import { authService } from '../../src/services/api/auth.service';
import { initMessaging } from '../../src/features/messaging';
import { messagingService } from '../../src/services/api/messaging.service';
import { notificationService } from '../../src/services/api/notification.service';
import type { ModerationReport } from '../../src/types/marketplace';

let reports: ModerationReport[];
let changed: () => void;
const report: ModerationReport = { id: 'report-1', reporterId: 'buyer', reporterName: 'Buyer Student', targetType: 'USER', targetId: 'seller', reportedUserId: 'seller', targetTitle: 'Reported Seller', reason: 'Suspicious behavior', details: 'Requested advance payment', timestamp: '2026-12-10T10:00:00Z', status: 'OPEN', reportedUser: { id: 'seller', fullName: 'Reported Seller', email: 'seller@mu.edu.et', status: 'APPROVED', studentProfile: { department: 'Engineering' } } };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('tradex_auth_token', 'test-token');
  vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ id: 'admin', fullName: 'Admin', email: 'admin@mu.edu.et', verified: true, role: 'ADMIN', status: 'APPROVED' });
  const doc = new DOMParser().parseFromString(fs.readFileSync('admin/index.html', 'utf8'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  reports = [];
  vi.spyOn(chatService, 'onReportChange').mockImplementation(listener => { changed = listener; return () => {}; });
  vi.spyOn(chatService, 'onConnectionChange').mockImplementation(() => () => {});
  vi.spyOn(adminService, 'fetchVerifications').mockResolvedValue([]);
  vi.spyOn(adminService, 'fetchStudents').mockResolvedValue([]);
  vi.spyOn(adminService, 'fetchReports').mockImplementation(async () => structuredClone(reports));
  vi.spyOn(adminService, 'fetchAuditLogs').mockResolvedValue([]);
  vi.spyOn(adminService, 'fetchSummary').mockResolvedValue({ pendingVerificationsCount: 0, openReportsCount: 0, verifiedStudentsCount: 0, totalListingsCount: 0 });
  vi.spyOn(adminService, 'fetchBanner').mockResolvedValue(null);
  vi.spyOn(adminService, 'fetchAdmins').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

async function openReports() {
  initAdmin();
  await vi.waitFor(() => expect(document.getElementById('admin-nav-reports-badge')?.textContent).toBe('0'));
  document.getElementById('admin-tab-btn-reports')!.click();
  await new Promise(resolve => setTimeout(resolve, 0));
}

describe('Admin report synchronization', () => {
  it('adds reports from a real-time invalidation without refreshing the page', async () => {
    await openReports();
    reports = [structuredClone(report)];
    changed();
    await vi.waitFor(() => expect(document.querySelector('[data-report-id="report-1"]')).not.toBeNull());
    expect(document.getElementById('admin-reports-container')!.textContent).toContain('Reported Seller');
    expect(document.getElementById('admin-reports-container')!.textContent).toContain('seller@mu.edu.et');
    expect(document.getElementById('admin-reports-container')!.textContent).toContain('Engineering');
    expect(document.getElementById('admin-nav-reports-badge')!.textContent).toBe('1');
  });

  it('retains resolved report history and synchronizes reported-user status', async () => {
    await openReports();
    reports = [structuredClone(report)];
    changed();
    await vi.waitFor(() => expect(document.querySelector('[data-report-id="report-1"]')).not.toBeNull());
    vi.spyOn(adminService, 'resolveReport').mockImplementation(async () => {
      reports[0] = { ...reports[0], status: 'RESOLVED', resolutionNote: 'Confirmed violation', reportedUser: { ...report.reportedUser!, status: 'SUSPENDED' } };
      return true;
    });
    document.querySelector<HTMLButtonElement>('[data-report-action="SUSPEND_USER"]')!.click();
    await vi.waitFor(() => expect(document.getElementById('admin-reports-container')!.textContent).toContain('RESOLVED'));
    expect(document.getElementById('admin-reports-container')!.textContent).toContain('SUSPENDED');
    expect(document.getElementById('admin-reports-container')!.textContent).toContain('Confirmed violation');
    expect(document.querySelector('[data-report-id="report-1"] [data-report-action]')).toBeNull();
    expect(document.getElementById('admin-nav-reports-badge')!.textContent).toBe('0');
  });

  it('discards an older report fetch after a newer real-time change', async () => {
    await openReports();
    let finish!: (value: ModerationReport[]) => void;
    vi.mocked(adminService.fetchReports).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    changed();
    reports = [{ ...structuredClone(report), status: 'DISMISSED', resolutionNote: 'No violation' }];
    changed();
    finish([structuredClone(report)]);
    await vi.waitFor(() => expect(document.getElementById('admin-reports-container')!.textContent).toContain('DISMISSED'));
    expect(document.querySelector('[data-report-id="report-1"] [data-report-action]')).toBeNull();
  });
});

describe('Report submission acknowledgement', () => {
  async function openChat() {
    const doc = new DOMParser().parseFromString(fs.readFileSync('index.html', 'utf8'), 'text/html');
    document.body.innerHTML = doc.body.innerHTML;
    vi.spyOn(messagingService, 'fetchConversations').mockResolvedValue([{ id: 'conversation', seller: 'Seller', item: 'Book', img: '', priceLabel: '100 ETB', pinned: false, lastTime: '', sharedMedia: [], messages: [] }]);
    vi.spyOn(messagingService, 'fetchMessages').mockResolvedValue([]);
    vi.spyOn(chatService, 'subscribeConversation').mockImplementation(() => {});
    vi.spyOn(notificationService, 'markConversationNotificationsRead').mockResolvedValue(undefined);
    initMessaging({ getListings: () => [], getSelectedListing: () => undefined, openItemDetails: vi.fn() });
    await vi.waitFor(() => expect(document.querySelector('.conv-item')).not.toBeNull());
  }
  it('does not announce success before the server confirms and prevents double clicks', async () => {
    await openChat();
    let finish!: (value: { id: string; duplicate: boolean }) => void;
    const submission = vi.spyOn(messagingService, 'reportConversation').mockReturnValue(new Promise(resolve => { finish = resolve; }));
    document.getElementById('btn-report-chat')!.click();
    document.getElementById('btn-chat-flag')!.click();
    expect(submission).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.tradex-toast-message')).toBeNull();
    finish({ id: 'saved-report', duplicate: false });
    await vi.waitFor(() => expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Reported Seller'));
  });
  it('shows failure instead of falsely reporting success', async () => {
    await openChat();
    vi.spyOn(messagingService, 'reportConversation').mockRejectedValue(new Error('Database unavailable'));
    document.getElementById('btn-report-chat')!.click();
    await vi.waitFor(() => expect(document.querySelector('.tradex-toast-message')?.textContent).toContain('Could not submit'));
    expect(document.querySelector('.tradex-toast-message')?.textContent).not.toContain('Reported Seller');
  });
});
