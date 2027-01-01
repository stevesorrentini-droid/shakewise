import { test, expect } from '@playwright/test';
import { mockEmptyTables, openApp, ref, signInAs } from './helpers';

// The homepage as a visitor meets it: who it's for, what Pro costs and how to start, who's behind
// it, and the pages it links to (pricing, about, the Backbar comparison).

test.describe('Homepage for a first-time visitor', () => {
  test('names who it is for, has one headline, and two clear ways to start', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('What does your pour really cost?');
    await expect(page.locator('header#top').getByText('Shakewise · free pour cost calculator for bars and restaurants')).toBeVisible();
    await expect(page.getByTestId('hero-start-free')).toHaveAttribute('href', '#calculator');
    await expect(page.getByTestId('hero-see-pro')).toHaveText('See Pro, $29/month');
    await expect(page.getByTestId('usage-line').first()).toContainText('people opened Shakewise in the last 30 days');
    await expect(page.getByTestId('usage-line').first()).toContainText('Legacy Hotel at IMG Academy');
  });

  test('See Pro goes to the pricing cards: Free at $0, Pro at $29 a month with the trial', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('hero-see-pro').click();
    await expect(page.getByTestId('pricing')).toBeInViewport();
    await expect(page.getByTestId('pricing-free')).toContainText('$0');
    await expect(page.getByTestId('pricing-pro-price')).toHaveText('$29/month per venue');
    await expect(page.getByTestId('pricing-pro')).toContainText('30-day free trial, cancel anytime');
    await expect(page.getByTestId('not-for')).toHaveText(
      "Built for single-venue bars and restaurants. If you run a multi-venue group, this probably isn't your tool.",
    );
  });

  test('the three jobs, the questions and the founder are on the page; no quotes until there are real ones', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('job-price-the-menu')).toContainText('Price the menu at your target cost');
    await expect(page.getByTestId('job-count-by-voice')).toContainText('Count your back bar by voice');
    await expect(page.getByTestId('job-see-whats-missing')).toContainText("See what's missing against your sales reports");
    await expect(page.getByTestId('faq').locator('details')).toHaveCount(8);
    await expect(page.getByTestId('founder')).toContainText('Run by Steven Sorrentini');
    await expect(page.getByTestId('quotes')).toHaveCount(0);
  });

  test('the footer links to pricing, about and the Backbar comparison', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('pricing-link')).toHaveAttribute('href', '/pricing');
    await expect(page.getByTestId('footer-about-link')).toHaveAttribute('href', '/about');
    await expect(page.getByTestId('vs-backbar-link')).toHaveAttribute('href', '/vs/backbar');
  });
});

test.describe('Starting Pro from the pricing card', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signed out: the card asks for an email right there', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('pricing-pro-cta').click();
    await expect(page.getByTestId('pricing-pro')).toContainText('we email you a code');
  });

  test('signed in: the marketing sections step aside for the app', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockEmptyTables(page);
    await openApp(page);
    await expect(page.getByTestId('hero-ctas')).toHaveCount(0);
    await expect(page.getByTestId('pricing')).toHaveCount(0);
    await expect(page.getByTestId('pricing-link')).toBeVisible();
  });
});

test.describe('Pages linked from the homepage', () => {
  test('/pricing: the cards, the plans line by line, and the questions', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page).toHaveTitle('Pricing: free pour cost calculator and Pro plan · Shakewise');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pricing');
    await expect(page.getByTestId('plans-table')).toContainText('Inventory counts by voice');
    await expect(page.getByTestId('plans-table')).toContainText('$29/month per venue');
    await expect(page.getByTestId('faq')).toBeVisible();
  });

  test('/vs/backbar: an honest side by side, dated, linking to its source', async ({ page }) => {
    await page.goto('/vs/backbar');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Shakewise vs Backbar');
    await expect(page.getByTestId('vs-table')).toContainText('Essential $99/month');
    await expect(page.getByRole('heading', { name: 'When is Backbar the better fit?' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'its pricing page' })).toHaveAttribute('href', 'https://getbackbar.com/pricing');
    await expect(page.getByTestId('vs-table')).toContainText('Connect Toast');
    await expect(page.getByText('No direct POS connection')).toHaveCount(0);
  });

  test('/about: who runs it and why', async ({ page }) => {
    await page.goto('/about');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About Shakewise');
    await expect(page.getByTestId('founder')).toContainText('Run by Steven Sorrentini');
  });

  test('the sitemap lists the new pages, and llms.txt describes the product', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    for (const path of ['/pricing', '/vs/backbar', '/about']) expect(sitemap).toContain(`https://www.shakewise.app${path}`);
    const llms = await request.get('/llms.txt');
    expect(llms.status()).toBe(200);
    expect(await llms.text()).toContain('Shakewise Pro: $29/month per venue');
  });
});
