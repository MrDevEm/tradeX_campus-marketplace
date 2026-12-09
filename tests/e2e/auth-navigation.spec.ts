import { expect, test } from '@playwright/test';

test('guest posting returns to the original listing action after sign-in', async ({ page }) => {
  let publishRequests = 0;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/listings') && request.method() === 'POST') publishRequests++;
    if (path.endsWith('/auth/login')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          token: 'browser-test-session',
          user: { id: 'browser-student', fullName: 'Test Student', email: 'student@mu.edu.et', status: 'APPROVED', role: 'STUDENT', verified: true },
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], error: null }) });
  });

  await page.goto('/');
  const originalUrl = page.url();
  await page.locator('#btn-post-listing-feed').click();
  await expect(page.locator('#modal-auth')).toHaveClass(/is-open/);
  await expect(page.locator('#modal-create-listing')).not.toHaveClass(/is-open/);
  await expect(page.locator('.tradex-toast:not([hidden])')).toContainText('Please sign in');
  expect(publishRequests).toBe(0);

  await page.locator('#form-login input[type=email]').fill('student@mu.edu.et');
  await page.locator('#form-login input[type=password]').fill('TestPassword123!');
  await page.locator('#form-login button[type=submit]').click();
  await expect(page.locator('#modal-auth')).not.toHaveClass(/is-open/);
  await expect(page.locator('#modal-create-listing')).toHaveClass(/is-open/);
  await expect(page).toHaveURL(originalUrl);
  expect(publishRequests).toBe(0);
  await expect(page.locator('body')).not.toContainText('Missing Bearer token');
});
