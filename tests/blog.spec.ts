import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

test.describe('Blog', () => {
  test('the homepage footer leads to the list, and the list to an article', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('footer-blog-link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Blog');
    await page.getByTestId('blog-list').getByRole('link', { name: /How to calculate pour cost/ }).click();
    await expect(page).toHaveURL(/\/blog\/how-to-calculate-pour-cost$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to calculate pour cost, step by step');
    await expect(page.getByTestId('blog-try')).toHaveAttribute('href', '/');
  });

  // Worked out by hand: $28 ÷ 25.36 oz × 2 oz = $2.21, ÷ $12 = 18.4%.
  test('the pour cost example adds up', async ({ page }) => {
    await page.goto('/blog/how-to-calculate-pour-cost');
    await expect(page.getByTestId('blog-body')).toContainText('$2.21 ÷ $12 = 18.4%');
  });

  // Margarita by hand: 2.208 + 1.005 + 0.281 + 0.094 = $3.59; ÷ 0.20 = $17.94, rounded up to $18.00.
  test('the pricing example adds up', async ({ page }) => {
    await page.goto('/blog/how-to-price-a-cocktail');
    await expect(page.getByTestId('blog-body')).toContainText('costs $3.59 to make');
    await expect(page.getByTestId('blog-body')).toContainText('Round up to the next quarter, $18.00');
  });

  test('an article names its own address and tells Google it is an article', async ({ page }) => {
    await page.goto('/blog/how-to-price-a-cocktail');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.shakewise.app/blog/how-to-price-a-cocktail');
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'article');
    // Every page also carries the site's Organization (root layout); pick the article's own block.
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b));
    const data = blocks.find((d) => d['@type'] === 'BlogPosting');
    expect(data).toMatchObject({ '@type': 'BlogPosting', headline: 'How to price a cocktail to hit a 20% pour cost' });
  });

  test('the sitemap lists the blog and its articles', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>https://www.shakewise.app/blog</loc>');
    expect(sitemap).toContain('<loc>https://www.shakewise.app/blog/how-to-calculate-pour-cost</loc>');
  });

  test("an unknown article says so, and asks Google not to list it", async ({ page }) => {
    expect((await page.goto('/blog/no-such-article'))!.status()).toBe(404);
    await expect(page.getByText('This page could not be found.')).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  });

  test('fits a phone without scrolling sideways', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const path of ['/blog', '/blog/how-to-calculate-pour-cost', '/blog/how-to-price-a-cocktail']) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    }
  });
});
