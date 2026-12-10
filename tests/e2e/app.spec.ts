import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Public Marketplace E2E, Responsive & Accessibility', () => {
  test('renders marketplace, filters listings, opens item modal, and passes axe-core audit', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          text.includes('tradex-backend-rw51.onrender.com') ||
          text.includes('Failed to load resource') ||
          text.includes('Error refreshing admin dashboard data') ||
          text.includes('[GSI_LOGGER]') ||
          text.includes('accounts.google.com') ||
          text.includes('ssl.gstatic.com')
        ) {
          return;
        }
        consoleErrors.push(text);
      }
    });

    await page.route('**/api/auth/**', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ data: null, error: { code: 'UNAUTHORIZED', message: 'Not signed in' } }),
      });
    });

    await page.route('**/api/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            {
              id: 'e2e-listing-1',
              title: 'MacBook Pro 14 M2',
              price: 45000,
              priceLabel: '45,000 ETB',
              type: 'Buy/Sell',
              typeClass: 'badge-sell',
              category: 'Electronics',
              condition: 'Like New',
              seller: 'Dawit M.',
              sellerId: 'e2e-seller-1',
              dept: 'Computer Science',
              spot: 'Main Campus',
              time: 'Just now',
              desc: 'Clean campus laptop in great condition.',
              img: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
              sold: false,
              status: 'ACTIVE',
              createdAt: '2026-12-08T10:00:00Z',
            },
            {
              id: 'e2e-listing-2',
              title: 'Calculus III Textbook',
              price: 450,
              priceLabel: '450 ETB',
              type: 'Buy/Sell',
              typeClass: 'badge-sell',
              category: 'Books',
              condition: 'Good',
              seller: 'Sara B.',
              sellerId: 'e2e-seller-2',
              dept: 'Mathematics',
              spot: 'Science Library',
              time: '1h ago',
              desc: 'Annotated study guide.',
              img: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
              sold: false,
              status: 'ACTIVE',
              createdAt: '2026-12-08T09:00:00Z',
            },
          ],
          error: null,
          meta: { total: 2 },
        }),
      });
    });

    await page.goto('/');
    await expect(page).toHaveTitle(/tradeX/i);

    const cards = page.locator('#listings-grid .listing-card');
    await expect(cards.first()).toBeVisible();
    const initialCount = await cards.count();
    expect(initialCount).toBeGreaterThan(0);

    // Search filter
    const searchInput = page.locator('#search-input');
    await searchInput.fill('MacBook');
    await expect(cards).toHaveCount(1);

    // Clear search and open first item modal
    await searchInput.fill('');
    await cards.first().locator('.btn-open-item').click();
    await expect(page.locator('#modal-details')).toHaveClass(/is-open/);
    await page.locator('#btn-close-details').click();

    // Check horizontal overflow (responsive)
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasOverflow).toBe(false);

    // Accessibility audit via axe-core
    const a11yResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(a11yResults.violations, JSON.stringify(a11yResults.violations, null, 2)).toEqual([]);

    expect(consoleErrors).toEqual([]);
  });
});

test.describe('Admin Dashboard E2E, Auth Gate, Tabs & Accessibility', () => {
  test('enforces login gate, switches tabs when authenticated, signs out, and passes axe-core audit', async ({ page }) => {
    await page.goto('http://127.0.0.1:4174');

    // Login overlay visible initially
    await expect(page.locator('#admin-login-overlay')).toBeVisible();

    // Inject authenticated ADMIN session for UI workflow verification
    await page.evaluate(() => {
      localStorage.setItem('tradex_auth_token', 'e2e-admin-token');
      localStorage.setItem(
        'tradex_auth_user',
        JSON.stringify({
          id: 'e2e-admin',
          email: 'admin@aau.edu.et',
          fullName: 'E2E Campus Admin',
          role: 'ADMIN',
          status: 'APPROVED',
        })
      );
    });
    await page.reload();

    await expect(page.locator('body')).toHaveClass(/is-authenticated/);
    await expect(page.locator('#admin-pane-overview')).toHaveClass(/is-active/);

    // Navigate tabs
    await page.locator('#admin-tab-btn-products').click();
    await expect(page.locator('#admin-pane-products')).toHaveClass(/is-active/);

    await page.locator('#admin-tab-btn-students').click();
    await expect(page.locator('#admin-pane-students')).toHaveClass(/is-active/);

    // Accessibility audit via axe-core on Admin Dashboard
    const a11yResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(a11yResults.violations, JSON.stringify(a11yResults.violations, null, 2)).toEqual([]);

    // Sign out dropdown clears session
    await page.locator('#admin-staff-chip-btn').click();
    await expect(page.locator('#admin-staff-dropdown')).toBeVisible();
    await page.locator('#btn-admin-dropdown-signout').click();
    await page.waitForFunction(() => localStorage.getItem('tradex_auth_token') === null);
    await expect(page.locator('#admin-login-overlay')).toBeVisible();
  });
});
