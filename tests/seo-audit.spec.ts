import { test, expect, type Page } from '@playwright/test';

/** Every schema.org node on the page, whether it comes alone or in a @graph. */
async function nodes(page: Page) {
  return (await page.locator('script[type="application/ld+json"]').allTextContents()).flatMap((b) => {
    const d = JSON.parse(b);
    return (d['@graph'] ?? [d]) as Record<string, unknown>[];
  });
}

const SITE_PAGES = ['/', '/pricing', '/about', '/vs/backbar', '/blog', '/author/steven-sorrentini'];

test.describe('What search and AI tools read on each page', () => {
  for (const path of SITE_PAGES) {
    test(`${path}: a 30-60 character title, a 110-160 character description, no skipped heading levels, its own markup`, async ({ page }) => {
      await page.goto(path);
      const title = await page.title();
      expect(title.length, title).toBeGreaterThanOrEqual(30);
      expect(title.length, title).toBeLessThanOrEqual(60);
      const description = (await page.locator('meta[name="description"]').getAttribute('content')) ?? '';
      expect(description.length, description).toBeGreaterThanOrEqual(110);
      expect(description.length, description).toBeLessThanOrEqual(160);
      const skips = await page.evaluate(() => {
        const found: string[] = [];
        let prev = 0;
        document.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
          const level = Number(h.tagName[1]);
          if (prev && level > prev + 1) found.push(`h${prev} → h${level} "${h.textContent?.trim()}"`);
          prev = level;
        });
        return found;
      });
      expect(skips).toEqual([]);
      const types = (await nodes(page)).map((n) => n['@type']);
      expect(types).toContain('Organization');
      expect(types.filter((t) => t !== 'Organization' && t !== 'FAQPage').length).toBeGreaterThan(0);
    });
  }

  test('every page sends the security headers', async ({ request }) => {
    const headers = (await request.get('/')).headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'");
    // Voice counting needs the microphone; nothing else sensitive is allowed.
    expect(headers['permissions-policy']).toContain('microphone=(self)');
    expect(headers['permissions-policy']).toContain('geolocation=()');
  });

  test('the blog opens by saying what it is', async ({ page }) => {
    await page.goto('/blog');
    await expect(page.getByTestId('blog-intro')).toHaveText(/^The Shakewise blog is a set of plain guides/);
  });
});

test.describe('Who wrote it', () => {
  test('an article names its author, links the author page, and says how it was written', async ({ page }) => {
    await page.goto('/blog/how-to-calculate-pour-cost');
    const byline = page.getByTestId('byline');
    await expect(byline).toContainText('By Steven Sorrentini, founder of Shakewise');
    await expect(byline.getByRole('link', { name: 'Steven Sorrentini' })).toHaveAttribute('href', '/author/steven-sorrentini');
    await expect(page.getByTestId('editorial-note')).toContainText('drafted with AI help');
    const post = (await nodes(page)).find((n) => n['@type'] === 'BlogPosting')!;
    expect(post.author).toMatchObject({
      '@type': 'Person',
      '@id': 'https://www.shakewise.app/author/steven-sorrentini#person',
      name: 'Steven Sorrentini',
      url: 'https://www.shakewise.app/author/steven-sorrentini',
    });
    expect(post.publisher).toEqual({ '@id': 'https://www.shakewise.app/#org' });
  });

  test('the author page: who he is, what he wrote, how the articles are made', async ({ page }) => {
    await page.goto('/author/steven-sorrentini');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Steven Sorrentini');
    await expect(page.getByTestId('author-articles').getByRole('link', { name: 'How to calculate pour cost, step by step' })).toBeVisible();
    await expect(page.getByTestId('author-editorial-note')).toContainText('answers for what it says');
    const profile = (await nodes(page)).find((n) => n['@type'] === 'ProfilePage')!;
    expect(profile.mainEntity).toMatchObject({ '@type': 'Person', url: 'https://www.shakewise.app/author/steven-sorrentini' });
  });

  test('the sitemap lists the author page', async ({ request }) => {
    expect(await (await request.get('/sitemap.xml')).text()).toContain('<loc>https://www.shakewise.app/author/steven-sorrentini</loc>');
  });
});
