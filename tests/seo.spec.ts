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

test.describe('What Google reads', () => {
  test('the title and description say what people search for; structured data says it is a free web app', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Shakewise · Free pour cost calculator and bar inventory app');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /pour cost calculator/);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const nodes = blocks.flatMap((b) => {
      const d = JSON.parse(b);
      return d['@graph'] ?? [d];
    });
    expect(nodes.find((n) => n['@type'] === 'WebApplication')).toMatchObject({ name: 'Shakewise', url: 'https://www.shakewise.app/' });
    expect(nodes.find((n) => n['@type'] === 'WebApplication').offers[0]).toMatchObject({ price: '0' });
    expect(nodes.find((n) => n['@type'] === 'Organization')).toMatchObject({ name: 'Shakewise', founder: { name: 'Steven Sorrentini' } });
    expect(nodes.find((n) => n['@type'] === 'FAQPage').mainEntity.length).toBeGreaterThan(3);
    // One headline per page.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByTestId('about-shakewise')).toContainText('free pour cost calculator and bar inventory app');
    await expect(page.getByTestId('searwise-link')).toHaveAttribute('href', 'https://www.searwise.app');
    // No ownership tag until GOOGLE_SITE_VERIFICATION is set in Vercel.
    await expect(page.locator('meta[name="google-site-verification"]')).toHaveCount(0);
  });
});

test.describe('Who is behind the site', () => {
  // One Organization, the same everywhere, from the root layout: home, landing, plain and blog pages.
  for (const path of ['/', '/pricing', '/about', '/vs/backbar', '/privacy', '/terms', '/blog']) {
    test(`${path} says Shakewise is the organization`, async ({ page }) => {
      await page.goto(path);
      const nodes = (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((b) => {
        const d = JSON.parse(b);
        return d['@graph'] ?? [d];
      });
      const orgs = nodes.filter((n) => n['@type'] === 'Organization' && n['@id']);
      expect(orgs).toHaveLength(1);
      expect(orgs[0]).toMatchObject({
        '@id': 'https://www.shakewise.app/#org',
        name: 'Shakewise',
        url: 'https://www.shakewise.app/',
        logo: 'https://www.shakewise.app/icon-512.png',
      });
      expect(orgs[0].sameAs).toEqual(expect.arrayContaining(['https://www.instagram.com/shakewise.app/', 'https://x.com/shakewiseapp', 'https://www.linkedin.com/company/shakewise']));
    });
  }
});

test.describe('Profiles in the footer', () => {
  for (const path of ['/', '/privacy', '/terms']) {
    test(`${path} links Instagram, X and LinkedIn, the same ones the markup names`, async ({ page }) => {
      await page.goto(path);
      const links = page.getByTestId('social-links');
      await expect(links.getByTestId('social-instagram')).toHaveAttribute('href', 'https://www.instagram.com/shakewise.app/');
      await expect(links.getByTestId('social-x')).toHaveAttribute('href', 'https://x.com/shakewiseapp');
      await expect(links.getByTestId('social-linkedin')).toHaveAttribute('href', 'https://www.linkedin.com/company/shakewise');
      await expect(links.getByTestId('social-x')).toHaveAttribute('rel', /\bme\b/);
    });
  }
});

test.describe('Link previews', () => {
  test('a shared link shows a title, a description and a 1200×627 picture', async ({ page, request }) => {
    await page.goto('/');
    const meta = (p: string) => page.locator(`meta[property="${p}"]`).first();
    await expect(meta('og:title')).toHaveAttribute('content', 'Shakewise · Free pour cost calculator and bar inventory app');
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
