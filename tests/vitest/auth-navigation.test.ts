// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

vi.mock('../../src/config/env.ts', () => ({
  ENV: { apiBaseUrl: 'http://localhost:3001/api', requestTimeoutMs: 60000 },
  isApiConfigured: vi.fn(() => false),
}));
import { initAuth } from '../../src/features/auth';
import { initMarketplace } from '../../src/features/marketplace';
import { authService } from '../../src/services/api/auth.service';
import { initDashboard } from '../../src/features/dashboard';
import { initMessaging } from '../../src/features/messaging';
import { apiRequest, setStoredAuthToken, setStoredAuthUser, getStoredAuthToken } from '../../src/services/api/client';
import { isApiConfigured } from '../../src/config/env';
import { requireAuthentication } from '../../src/utils/authNavigation';
import { initHistoryNavigation } from '../../src/utils/historyNav';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function signIn() {
  document.getElementById('form-login')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(authService.isAuthenticated()).toBe(true));
}
function unauthorized() {
  return new Response(JSON.stringify({ data: null, error: { code: 'UNAUTHORIZED', message: 'Authentication required. Missing Bearer token.' } }), { status: 401, headers: { 'Content-Type': 'application/json' } });
}


beforeEach(() => {
  vi.mocked(isApiConfigured).mockReturnValue(false);
  localStorage.clear();
  const doc = new DOMParser().parseFromString(fs.readFileSync('index.html', 'utf8'), 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  Element.prototype.scrollIntoView = vi.fn();
  initAuth();
});

describe('Protected action sign-in flow', () => {
  it('opens sign-in before guest posting, then returns to the listing form after login', async () => {
    const marketplace = initMarketplace({ onOpenChatForListing: vi.fn() });
    marketplace.openCreateListingModal();
    expect(document.getElementById('modal-auth')?.classList.contains('is-open')).toBe(true);
    expect(document.getElementById('modal-create-listing')?.classList.contains('is-open')).toBe(false);
    document.getElementById('form-login')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('modal-create-listing')?.classList.contains('is-open')).toBe(true));
    expect(authService.isAuthenticated()).toBe(true);
    expect(document.getElementById('modal-auth')?.classList.contains('is-open')).toBe(false);
  });
});


describe('Authentication recovery and mobile entry points', () => {
  it.each(['btn-create-listing-hero', 'btn-post-listing-feed', 'btn-post-listing-nav', 'footer-post-link'])(
    'guards posting through %s', id => {
      initMarketplace({ onOpenChatForListing: vi.fn() });
      document.getElementById(id)!.click();
      expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(true);
      expect(document.getElementById('modal-create-listing')!.classList.contains('is-open')).toBe(false);
    }
  );

  it.each(['btn-my-listings-nav', 'mobile-btn-my-listings'])(
    'returns to My Listings after signing in through %s', async id => {
      initDashboard({ openCreateListingModal: vi.fn(), openInboxModal: vi.fn() });
      document.getElementById(id)!.click();
      expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(true);
      await signIn();
      expect(document.getElementById('dashboard-view-container')!.classList.contains('is-active')).toBe(true);
      expect(document.getElementById('dash-listings-wrap')!.style.display).toBe('block');
    }
  );

  it('returns to the selected seller without sending a message automatically', async () => {
    const messaging = initMessaging({ getListings: () => [], openItemDetails: vi.fn(), getSelectedListing: () => undefined });
    const listing = { id: 'listing-target', title: 'Physics textbook', category: 'Books', type: 'Buy / Sell', typeClass: 'type-sell', price: 100, priceLabel: '100 ETB', condition: 'Good', seller: 'Seller Student', sellerId: 'other-student', dept: 'Physics', desc: '', img: '' } as const;
    messaging.openChatForListing(listing);
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(true);
    await signIn();
    expect(document.getElementById('modal-messaging')!.classList.contains('is-open')).toBe(true);
    expect(document.getElementById('active-chat-seller')!.textContent).toContain('Seller Student');
    expect((document.getElementById('chat-msg-input') as HTMLInputElement).value).toBe('');
  });

  it('returns to posting after completing registration and the student profile', async () => {
    initMarketplace({ onOpenChatForListing: vi.fn() }).openCreateListingModal();
    await authService.register({ fullName: 'New Student', email: 'new@mu.edu.et', password: 'TestPassword123!', studentId: 'UGR/9001/16', department: 'Physics', academicYear: '2nd Year' });
    await authService.verifyEmail({ email: 'new@mu.edu.et', otp: '123456' });
    (document.getElementById('upload-full-name') as HTMLInputElement).value = 'New Student';
    (document.getElementById('upload-department') as HTMLInputElement).value = 'Physics';
    document.getElementById('form-upload-id')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.getElementById('modal-create-listing')!.classList.contains('is-open')).toBe(true));
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(false);
  });

  it('cancels the original action when sign-in is dismissed', async () => {
    const marketplace = initMarketplace({ onOpenChatForListing: vi.fn() });
    marketplace.openCreateListingModal();
    document.getElementById('btn-close-auth')!.click();
    await Promise.resolve();
    document.getElementById('btn-login')!.click();
    await signIn();
    expect(document.getElementById('modal-create-listing')!.classList.contains('is-open')).toBe(false);
  });

  it('rejects a cached profile without an API token as an authenticated session', () => {
    vi.mocked(isApiConfigured).mockReturnValue(true);
    setStoredAuthUser({ id: 'cached', fullName: 'Student', email: 'student@mu.edu.et', role: 'STUDENT', status: 'APPROVED', verified: true });
    expect(requireAuthentication(vi.fn())).toBe(false);
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(true);
  });

  it('reopens a draft after an expired session without replaying the failed publish request', async () => {
    const modal = document.getElementById('modal-create-listing')!;
    const title = document.getElementById('create-title') as HTMLInputElement;
    modal.classList.add('is-open');
    title.value = 'Unsaved textbook';
    setStoredAuthToken('expired-token');
    vi.mocked(isApiConfigured).mockReturnValue(true);
    const fetchMock = vi.fn().mockResolvedValue(unauthorized());
    vi.stubGlobal('fetch', fetchMock);
    await expect(apiRequest('/listings', { method: 'POST', body: { title: title.value } })).rejects.toThrow('Please sign in to continue.');
    expect(getStoredAuthToken()).toBeNull();
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(true);
    expect(document.body.textContent).not.toContain('Missing Bearer');
    vi.mocked(isApiConfigured).mockReturnValue(false);
    await signIn();
    expect(modal.classList.contains('is-open')).toBe(true);
    expect(title.value).toBe('Unsaved textbook');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps invalid-login errors friendly without starting another authentication flow', async () => {
    vi.mocked(isApiConfigured).mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));
    await expect(apiRequest('/auth/login', { method: 'POST', body: {} })).rejects.toThrow('Email or password is incorrect.');
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(false);
  });

  it('does not interrupt public browsing when restoring an expired session', async () => {
    vi.mocked(isApiConfigured).mockReturnValue(true);
    setStoredAuthToken('expired-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(unauthorized()));
    await authService.restoreSession();
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(false);
  });

  it('keeps approval errors separate from sign-in failures', async () => {
    vi.mocked(isApiConfigured).mockReturnValue(true);
    setStoredAuthToken('pending-student-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: 'VERIFICATION_REQUIRED', message: 'technical role guard' } }), { status: 403, headers: { 'Content-Type': 'application/json' } })));
    await expect(apiRequest('/listings', { method: 'POST' })).rejects.toThrow('needs to be approved');
    expect(getStoredAuthToken()).toBe('pending-student-token');
    expect(document.getElementById('modal-auth')!.classList.contains('is-open')).toBe(false);
  });

  it('preserves draft state when sign-in recovery is managed by browser history', async () => {
    const create = document.getElementById('modal-create-listing')!;
    const auth = document.getElementById('modal-auth')!;
    const stop = initHistoryNavigation([
      { id: 'create-listing', element: create, activeClass: 'is-open', onClose: () => create.classList.remove('is-open') },
      { id: 'auth', element: auth, activeClass: 'is-open', onClose: () => auth.classList.remove('is-open') },
    ]);
    try {
      create.classList.add('is-open');
      await new Promise(resolve => setTimeout(resolve, 10));
      requireAuthentication(() => create.classList.add('is-open'));
      await new Promise(resolve => setTimeout(resolve, 10));
      await signIn();
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(create.classList.contains('is-open')).toBe(true);
      expect(auth.classList.contains('is-open')).toBe(false);
    } finally { stop(); }
  });
});
