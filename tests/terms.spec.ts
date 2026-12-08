import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

/** Stripe expects public terms before live payments: price, trial, cancelling and refunds, in plain words. */
test.describe('Terms page', () => {
  test('is linked from the calculator and says the main things in plain words', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('terms-link').click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { name: 'Terms of Service', level: 1 })).toBeVisible();
    await expect(page.getByText('Shakewise is run by Steven Sorrentini, a sole proprietor in Florida, doing business as Shakewise.')).toBeVisible();
    // The price, the trial and refunds come from the same numbers the app charges.
    await expect(page.getByText('Shakewise Pro is $29/month per venue, billed monthly.')).toBeVisible();
    await expect(page.getByText('Pro starts with a 30-day free trial.')).toBeVisible();
    await expect(page.getByText("We don't refund part months.").first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Florida law' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'stevesorrentini@gmail.com' }).first()).toHaveAttribute('href', /^mailto:/);
  });

  test('opens on its own address, and links to the privacy policy and back', async ({ page }) => {
    const res = await page.goto('/terms');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle('Terms · Shakewise');
    await page.getByRole('link', { name: 'Privacy policy' }).first().click();
    await expect(page).toHaveURL(/\/privacy$/);
    await page.getByRole('link', { name: 'Terms' }).click();
    await expect(page).toHaveURL(/\/terms$/);
  });
});
