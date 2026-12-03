import { test, expect } from '@playwright/test';
import { openApp, ref } from './helpers';

/** Visitors from Instagram open on "Count your bar by voice. Try it →"; the calculator is one tap away. */
const FROM_IG = '/?utm_source=ig&utm_medium=social&utm_content=link_in_bio';

test.describe('The first screen for Instagram visitors', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.beforeEach(async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/rest/v1/**`, (r) => r.fulfill({ json: [] }));
  });

  test('everyone else opens on the calculator, as before', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });

  test('from the link in bio: one line and one button, no flash of the calculator', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await openApp(page, FROM_IG);
    await expect(page.getByRole('heading', { name: 'Count your bar by voice.' })).toBeVisible();
    await expect(page.getByTestId('arrival-try')).toHaveText('Try it →');
    await expect(page.getByTestId('tab-spirits')).toBeHidden();
    await expect(page.getByText('Free beverage calculator')).toBeHidden();
    expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([]);
  });

  test('Try it → opens the demo bar at the voice count', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-try').click();
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('inventory-demo')).toBeVisible();
    await expect(page.getByTestId('voice-count')).toBeInViewport();
  });

  test('"Or cost a drink" goes to the calculator, and the rest of the visit stays there', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-skip').click();
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await openApp(page, FROM_IG);
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });
});

test.describe("The first screen in Instagram's own browser", () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.use({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)',
  });

  test('opens on the voice-count screen even without the tracking tag', async ({ page }) => {
    await page.route(`https://${ref}.supabase.co/rest/v1/**`, (r) => r.fulfill({ json: [] }));
    await openApp(page, '/?fbclid=abc');
    await expect(page.getByTestId('arrival-hero')).toBeVisible();
  });
});

test('the short link in bio, /ig, opens the Instagram screen with the tracking tags', async ({ page }) => {
  await page.goto('/ig');
  await expect(page).toHaveURL(/\/\?utm_source=ig&utm_medium=social&utm_content=link_in_bio$/);
  await expect(page.getByTestId('arrival-try')).toBeVisible();
});
