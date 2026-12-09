import { expect, test } from '@playwright/test';

test('action notifications reserve space for navigation and forms through bursts and resizing', async ({ page }) => {
  // The registration domain check is local, so no backend or real account is needed.
  await page.route('**/api/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ data: [], error: null }),
  }));
  await page.goto('/');
  await page.locator('#btn-login').click();
  await page.locator('#tab-register').click();
  const form = page.locator('#form-register');
  await form.locator('input').nth(0).fill('Test Student');
  await form.locator('input').nth(1).fill('UGR/9000/16');
  await form.locator('input').nth(2).fill('Computer Science');
  await form.locator('input').nth(3).fill('student@example.com');
  await form.locator('input').nth(4).fill('TestPassword123!');
  await form.locator('button[type=submit]').click();
  const visibleToast = page.locator('.tradex-toast:not([hidden])');
  await expect(visibleToast).toHaveCount(1);
  await expect(visibleToast).toContainText('official university email');

  const assertGeometry = async () => {
    await expect.poll(async () => page.evaluate(() => {
      const rail = document.getElementById('tradex-toast-container')!.getBoundingClientRect();
      const toast = document.querySelector('.tradex-toast:not([hidden])')!.getBoundingClientRect();
      const modal = document.querySelector('#modal-auth .modal-box')!.getBoundingClientRect();
      const navbar = document.querySelector('.top-navbar')!.getBoundingClientRect();
      return rail.bottom <= modal.top + 1 && rail.bottom <= navbar.top + 1 &&
        toast.left >= 0 && toast.right <= innerWidth && toast.bottom <= innerHeight &&
        modal.bottom <= innerHeight + 1;
    })).toBe(true);
  };
  await assertGeometry();
  // Repeated submissions must queue, never grow a stack over the form.
  await form.locator('button[type=submit]').click();
  await expect(visibleToast).toHaveCount(1);
  await visibleToast.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(visibleToast).toHaveCount(1);
  await assertGeometry();
  const originalSize = page.viewportSize()!;
  await page.setViewportSize({ width: originalSize.width, height: 360 });
  await assertGeometry();
  await visibleToast.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(page.locator('html')).not.toHaveClass(/has-toast/);
});
