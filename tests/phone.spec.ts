import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, mockUserUpdate, mockVenues, openApp, ref, signInAs, TEST_VENUE, type Row } from './helpers';

/**
 * Phones: the smallest screens in use, sideways, and the on-screen keyboard.
 * Firefox can't pretend to be a phone (no isMobile), so these run in Chrome and Safari.
 */

const SCREENS = [
  { name: 'small iPhone (320)', width: 320, height: 568 },
  { name: 'iPhone (390)', width: 390, height: 844 },
  { name: 'iPhone sideways', width: 844, height: 390 },
  { name: 'small iPhone sideways', width: 568, height: 320 },
];
const TABS = ['spirits', 'wine', 'sake', 'beer', 'cocktails', 'batches', 'menu'];

const rows = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace Kentucky Straight Bourbon Whiskey Single Barrel Select', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 12 },
  { id: 'mo', name: 'Modelo', category: 'beer', type: 'Lager', format: 'keg', size_ml: 58673, cost: 189, menu_price: 7 },
];

/** Problems a phone user would hit on what's on screen now. Empty means none. */
function phoneProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const name = (el: Element) => el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? (el as HTMLElement).innerText.trim().slice(0, 30);
    const shown = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    };
    if (document.documentElement.scrollWidth > width + 1) problems.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px on a ${width}px screen)`);
    for (const el of document.querySelectorAll('input, select, textarea')) {
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (shown(el) && size < 16) problems.push(`${name(el)}: ${size}px text, so iPhone zooms in when it's tapped`);
    }
    for (const el of document.querySelectorAll('button, a, select, [role=tab]')) {
      const box = el.getBoundingClientRect();
      if (shown(el) && (box.width < 24 || box.height < 24)) problems.push(`${name(el)}: ${Math.round(box.width)}×${Math.round(box.height)}px is too small to tap (24px minimum)`);
    }
    return problems;
  });
}

for (const screen of SCREENS) {
  test.describe(`On a ${screen.name}`, () => {
    test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no phone mode');
    test.skip(!ref, 'Supabase is not configured in .env.local');
    test.use({ viewport: { width: screen.width, height: screen.height }, isMobile: true, hasTouch: true });

    test('The Pass fits: the first-time question, venue cards, their glances, adding and editing a venue', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com', { role: null });
      await mockUserUpdate(page);
      await page.addInitScript(() => window.sessionStorage.removeItem('shakewise:venue-picked'));
      await mockVenues(page, [
        { ...TEST_VENUE, name: 'The Grand Hotel Rooftop Lounge & Pool Bar', last_view: 'spirits', last_active_at: new Date().toISOString() },
        { ...TEST_VENUE, id: '20000000-0000-4000-8000-000000000002', name: 'Patio', last_view: null },
      ]);
      await mockPriceItems(page, rows().map((r) => ({ ...r, venue_id: TEST_VENUE.id })) as Row[]);
      await mockInventory(page, []);
      await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
      await page.goto('/');
      await expect(page.getByTestId('role-chooser')).toBeVisible();
      expect(await phoneProblems(page), 'manager or bartender').toEqual([]);
      await page.getByTestId('role-manager').click();
      await expect(page.getByTestId('venue-card')).toHaveCount(2);
      expect(await phoneProblems(page), 'The Pass').toEqual([]);

      await page.getByTestId('venue-add-open').click();
      expect(await phoneProblems(page), 'adding a venue').toEqual([]);
      await page.getByRole('button', { name: 'Cancel' }).click();

      await page.getByTestId('venue-card-edit').first().click();
      await page.getByTestId('venue-delete').click();
      expect(await phoneProblems(page), 'editing a venue').toEqual([]);
    });

    test('every tab fits the screen, every field is big enough not to zoom, every button is big enough to tap', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, rows());
      await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
      await openApp(page);

      for (const tab of TABS) {
        await page.getByTestId(`tab-${tab}`).click();
        await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
        expect(await phoneProblems(page), `${tab} tab`).toEqual([]);
      }

      await page.getByTestId('add-bottle-open').click();
      expect(await phoneProblems(page), 'Add a bottle').toEqual([]);
      await page.getByTestId('add-save').scrollIntoViewIfNeeded();
      await expect(page.getByTestId('add-save')).toBeInViewport();
    });

    test('inventory: the count sheet and its results fit, with fields that don\'t zoom and buttons big enough to tap', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, rows());
      await mockInventory(page, []);
      await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
      await openApp(page);
      await page.getByTestId('view-inventory').click();
      expect(await phoneProblems(page), 'inventory home').toEqual([]);
      await page.getByTestId('inventory-start').click();
      expect(await phoneProblems(page), 'count sheet').toEqual([]);
      await page.getByTestId('count-full-plus').first().click();
      await page.getByTestId('count-save').click();
      await expect(page.getByTestId('count-results')).toBeVisible();
      expect(await phoneProblems(page), 'count results').toEqual([]);
    });

    test('import your bottle list: the picker and the review fit, with fields that don\'t zoom and buttons big enough to tap', async ({ page }) => {
      await signInAs(page, 'owner@testbar.com');
      await mockPriceItems(page, rows());
      await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
      await page.route('**/api/bottles/import', (route) =>
        route.fulfill({
          json: {
            vendor: '',
            invoiceDate: '',
            lines: ['Buffalo Trace', 'Campari', 'Lillet Blanc'].map((name, i) => ({
              id: `l${i}`, name, category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 750, units_per_case: null, cost: 20 + i, quantity: null, note: null, include: true,
            })),
          },
        }),
      );
      await openApp(page);
      await page.getByTestId('import-open').click();
      await expect(page.getByTestId('import-link')).toBeVisible();
      expect(await phoneProblems(page), 'import picker').toEqual([]);

      await page.getByTestId('import-file').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
      await expect(page.getByTestId('import-save')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('import-line').first()).toBeInViewport();
      expect(await phoneProblems(page), 'import review').toEqual([]);
    });

    test('signed out, Import bottle list opens a sign-in that fits, with an email field that doesn\'t zoom', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('import-open').click();
      await expect(page.getByTestId('import-sign-in-email')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('import-sign-in-submit')).toBeInViewport({ ratio: 1 });
      expect(await phoneProblems(page), 'signed-out import').toEqual([]);
    });

    test('a batch fits: every amount on screen without scrolling sideways, buttons big enough to tap', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('tab-cocktails').click();
      await page.getByTestId('batch-cocktail').click();
      await page.getByTestId('batch-dilution').filter({ hasText: 'Stirred 20%' }).click();
      await expect(page.getByTestId('batch-sheet')).toBeVisible();
      await page.getByTestId('batch-line-amount').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await expect(page.getByTestId('batch-line-amount').first()).toBeInViewport({ ratio: 1 });
      expect(await phoneProblems(page), 'batch').toEqual([]);
    });

    test('signed out, the sample invoice and its result fit, with buttons big enough to tap', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('invoice-open').click();
      await expect(page.getByTestId('invoice-sample')).toBeInViewport({ ratio: 1 });
      await page.getByTestId('invoice-sample').click();
      await expect(page.getByTestId('invoice-save')).toBeInViewport({ ratio: 1 });
      expect(await phoneProblems(page), 'sample review').toEqual([]);
      await page.getByTestId('invoice-save').click();
      await expect(page.getByTestId('invoice-summary')).toBeVisible();
      expect(await phoneProblems(page), 'sample result').toEqual([]);
    });

    test('cocktails: the builder and its staff spec fit, with fields that don\'t zoom and buttons big enough to tap', async ({ page }) => {
      await openApp(page);
      await page.getByTestId('tab-cocktails').click();
      await page.getByTestId('cocktail-spec').scrollIntoViewIfNeeded();
      await expect(page.getByTestId('spec-steps')).toBeVisible();
      expect(await phoneProblems(page), 'cocktails').toEqual([]);
      await page.getByTestId('new-house-made').click();
      await expect(page.getByTestId('house-made-yield')).toBeVisible();
      expect(await phoneProblems(page), 'house-made').toEqual([]);
    });

    test('all seven tabs show without swiping (they wrap to a second row)', async ({ page }) => {
      await openApp(page);
      const bar = (await page.getByRole('tablist').boundingBox())!;
      for (const tab of TABS) {
        const box = (await page.getByTestId(`tab-${tab}`).boundingBox())!;
        expect(box.x, `${tab} starts on screen`).toBeGreaterThanOrEqual(bar.x);
        expect(box.x + box.width, `${tab} ends on screen`).toBeLessThanOrEqual(bar.x + bar.width);
      }
    });
  });
}

test.describe('Invoice review held sideways', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'Firefox has no phone mode');
  test.skip(!ref, 'Supabase is not configured in .env.local');
  test.use({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true });

  test('the invoice lines get the room and Save stays on screen', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await page.route('**/api/invoices/read', (route) =>
      route.fulfill({
        json: {
          vendor: 'Southern Glazer’s',
          invoiceDate: '2026-11-28',
          lines: ['Buffalo Trace', 'Campari', 'Lillet Blanc'].map((name, i) => ({
            id: `l${i}`, name, category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 750, units_per_case: null, cost: 20 + i, quantity: 6, note: null, include: true,
          })),
        },
      }),
    );
    await openApp(page);
    await page.getByTestId('invoice-open').click();
    await expect(page.getByText('Photo or PDF of a distributor invoice.')).toBeVisible(); // shown while choosing a file

    await page.getByTestId('invoice-file').setInputFiles({ name: 'i.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByTestId('invoice-save')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Photo or PDF of a distributor invoice.')).toBeHidden();
    await expect(page.getByTestId('invoice-line').first()).toBeInViewport();
    expect(await phoneProblems(page)).toEqual([]);
  });
});
