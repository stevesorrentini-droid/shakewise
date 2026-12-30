import { test, expect } from '@playwright/test';
import { mockEmptyTables, openApp, ref } from './helpers';

/** Visitors from Instagram open on a quick pour cost calculator, as the posts promise; the full app is one tap away. */
const FROM_IG = '/?utm_source=ig&utm_medium=social&utm_content=link_in_bio';

test.describe('The first screen for Instagram visitors', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.beforeEach(async ({ page }) => {
    await mockEmptyTables(page);
  });

  test('everyone else opens on the calculator, as before', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });

  test('from the link in bio: the pour cost answer right away, no flash of the calculator', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await openApp(page, FROM_IG);
    await expect(page.getByTestId('arrival-hero').getByText('What does your pour really cost?')).toBeVisible();
    // The post's example: $28 for 750 ml, a 1.5 oz pour, 20% target.
    await expect(page.getByTestId('arrival-cost')).toHaveText('$1.66');
    await expect(page.getByTestId('arrival-charge')).toHaveText('$8.50');
    await expect(page.getByTestId('arrival-try')).toHaveText('Count your bar by voice');
    await expect(page.getByTestId('tab-spirits')).toBeHidden();
    // The regular header (and its one h1) is hidden behind this screen.
    await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
    await expect(page.getByTestId('arrival-see-pro')).toHaveAttribute('href', '#pricing');
    expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([]);
  });

  test('their own bottle: the answer follows every number, and a wrong one says what to fix', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-price').fill('45');
    await page.getByTestId('arrival-size').selectOption('1000');
    await page.getByTestId('arrival-pour').fill('2');
    await page.getByTestId('arrival-target').fill('18');
    // $45 for a litre is $1.33 an ounce; 2 oz is $2.66; at 18% that's $14.79, so $15.00.
    await expect(page.getByTestId('arrival-cost')).toHaveText('$2.66');
    await expect(page.getByTestId('arrival-charge')).toHaveText('$15.00');
    await page.getByTestId('arrival-pour').fill('40');
    await expect(page.getByTestId('arrival-result')).toContainText('a pour that fits the bottle');
  });

  test('Save your bar\'s prices opens the free sign-in right there', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-save-open').click();
    await expect(page.getByTestId('arrival-email')).toBeVisible();
    await expect(page.getByTestId('arrival-hero')).toBeVisible();
  });

  test('Count your bar by voice opens the demo bar at the voice count', async ({ page }) => {
    await openApp(page, FROM_IG);
    await page.getByTestId('arrival-try').click();
    await expect(page.getByTestId('arrival-hero')).toBeHidden();
    await expect(page.getByTestId('inventory-demo')).toBeVisible();
    await expect(page.getByTestId('voice-count')).toBeInViewport();
  });

  test('"Cost cocktails, wine and beer" goes to the full calculator, and the rest of the visit stays there', async ({ page }) => {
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

  test('opens on the Instagram screen even without the tracking tag', async ({ page }) => {
    await mockEmptyTables(page);
    await openApp(page, '/?fbclid=abc');
    await expect(page.getByTestId('arrival-hero')).toBeVisible();
  });
});

test('the short link in bio, /ig, opens the Instagram screen with the tracking tags', async ({ page }) => {
  await page.goto('/ig');
  await expect(page).toHaveURL(/\/\?utm_source=ig&utm_medium=social&utm_content=link_in_bio$/);
  await expect(page.getByTestId('arrival-try')).toBeVisible();
});
