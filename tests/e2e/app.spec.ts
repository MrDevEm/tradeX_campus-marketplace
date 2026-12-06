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
          text.includes('Error refreshing admin dashboard data')
        ) {
          return;
        }
        consoleErrors.push(text);
      }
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

    await page.locator('#admin-tab-btn-verif').click();
    await expect(page.locator('#admin-pane-verif')).toHaveClass(/is-active/);

    // Accessibility audit via axe-core on Admin Dashboard
    const a11yResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(a11yResults.violations, JSON.stringify(a11yResults.violations, null, 2)).toEqual([]);

    // Sign out dropdown clears session
    await page.locator('#admin-staff-chip-btn').click();
    await expect(page.locator('#admin-staff-dropdown')).toBeVisible();
    await page.locator('#btn-admin-dropdown-signout').click();
    await page.waitForLoadState('load');
    const token = await page.evaluate(() => localStorage.getItem('tradex_auth_token'));
    expect(token).toBeNull();
  });
});
