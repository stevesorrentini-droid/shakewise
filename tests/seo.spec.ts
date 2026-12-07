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
  });

  test('the sitemap lists the pages at their www address, and robots.txt points to it', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('<loc>https://www.shakewise.app/</loc>');
    expect(sitemap).toContain('<loc>https://www.shakewise.app/privacy</loc>');
    expect(sitemap).not.toContain('://shakewise.app');
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Sitemap: https://www.shakewise.app/sitemap.xml');
    expect(robots).toContain('Disallow: /api/');
  });
});
