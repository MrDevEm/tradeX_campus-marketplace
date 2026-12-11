import { test, expect } from '@playwright/test';

test('mobile information views preserve the original homepage and navigation', async ({ page, isMobile }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.campus-board')).toHaveCount(0);
  await expect(page.locator('#carousel-track')).toBeVisible();
  await expect(page.locator('#headline-line-1')).toHaveText('Buy, sell, and swap');
  await expect(page.locator('#headline-line-1')).toHaveCSS('opacity', '1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (isMobile) {
    await expect(page.locator('body > #how-it-works')).toBeHidden();
    await expect(page.locator('body > #activities')).toBeHidden();
    await expect(page.locator('body > #community')).toBeHidden();
    await page.locator('#btn-mobile-menu').click();
    await page.locator('#mobile-nav-drawer a[href="#community"]').click();
    await expect(page.locator('#campus-info-view')).toBeVisible();
    await page.locator('#campus-info-back').click();
    await expect(page.locator('#campus-info-view')).toBeHidden();
    await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden');
    await page.locator('.footer-wrap a[href="#how-it-works"]').click();
    await expect(page.locator('#campus-info-view')).toBeVisible();
    await expect(page.locator('#campus-info-content #how-it-works')).toBeVisible();
    await expect(page.locator('#campus-info-content #activities')).toBeVisible();
    await page.locator('#campus-info-back').click();
    await expect(page.locator('#campus-info-view')).toBeHidden();
    await page.goForward();
    await expect(page.locator('#campus-info-view')).toBeVisible();
    await page.goto('/#about', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#campus-info-title')).toHaveText('About TradeX');
    await expect(page.locator('#campus-info-content #community')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#campus-info-view')).toBeVisible();
    await page.locator('#campus-info-back').click();
    await expect(page.locator('#campus-info-view')).toBeHidden();
    await page.goto('/#safety', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#campus-info-title')).toHaveText('Campus safety');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('#campus-info-view')).toBeHidden();
    await expect(page.locator('body > #community')).toBeVisible();
  } else {
    await expect(page.locator('#how-it-works')).toBeVisible();
    await expect(page.locator('#community')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

