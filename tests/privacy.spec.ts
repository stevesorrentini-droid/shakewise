import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

/** Google needs a public privacy policy before "Continue with Google" can go to everyone. */
test.describe('Privacy page', () => {
  test('is linked from the calculator and says the main things in plain words', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('privacy-link').click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible();
    await expect(page.getByText("We don't sell your information")).toBeVisible();
    await expect(page.getByText('then discarded')).toBeVisible();
    await expect(page.getByRole('link', { name: 'stevesorrentini@gmail.com' }).first()).toHaveAttribute('href', /^mailto:/);
  });

  test('opens on its own address, for Google and Apple to link to', async ({ page }) => {
    const res = await page.goto('/privacy');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle('Privacy · Shakewise');
  });
});
