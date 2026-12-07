import { test, expect } from '@playwright/test';

/**
 * shakewise.app redirects to www.shakewise.app, and shakewise.vercel.app serves the same pages, so
 * Google reports "Page with redirect" for the old address. Each page names its one www address, and
 * the sitemap lists only those, so Google indexes the right one.
 */
test.describe('Search engines', () => {
  test('each page names its www address as the one to index', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.shakewise.app');
    await page.goto('/privacy');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.shakewise.app/privacy');
    await page.goto('/terms');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.shakewise.app/terms');
  });

  test('the sitemap lists the pages at their www address, and robots.txt points to it', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>https://www.shakewise.app/</loc>');
    expect(sitemap).toContain('<loc>https://www.shakewise.app/privacy</loc>');
    expect(sitemap).toContain('<loc>https://www.shakewise.app/terms</loc>');
    expect(sitemap).not.toContain('://shakewise.app');
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Sitemap: https://www.shakewise.app/sitemap.xml');
    expect(robots).toContain('Disallow: /api/');
  });
});

test.describe('Link previews', () => {
  test('a shared link shows a title, a description and a 1200×627 picture', async ({ page, request }) => {
    await page.goto('/');
    const meta = (p: string) => page.locator(`meta[property="${p}"]`).first();
    await expect(meta('og:title')).toHaveAttribute('content', 'Shakewise · Beverage costing for every pour');
    await expect(meta('og:url')).toHaveAttribute('content', 'https://www.shakewise.app');
    await expect(meta('og:image:width')).toHaveAttribute('content', '1200');
    await expect(meta('og:image:height')).toHaveAttribute('content', '627');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    // The picture itself is served (on the www address in production; here, the same path locally).
    const image = new URL((await meta('og:image').getAttribute('content'))!);
    const res = await request.get(image.pathname + image.search);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  });

  test('the privacy page shares as itself, with the same picture', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Privacy · Shakewise');
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://www.shakewise.app/privacy');
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute('content', /opengraph-image/);
  });
});
