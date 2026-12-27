import { test, expect, type Page } from '@playwright/test';
import { mockCountDrafts, mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow } from './helpers';

// Today, at the top: what needs the bar this shift, each line one tap from where it's done.

const BAR = [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27, par: 3 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, par: null },
];
const daysAgo = (d: number) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();
const line = (full: number) => ({ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received: 0 });

async function open(page: Page, counts: CountRow[], draft: Record<string, unknown> | null = null) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, BAR);
  await mockInventory(page, counts);
  await mockCountDrafts(page, draft);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await openApp(page);
}

test.describe('Today', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signed out there is no Today card', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('today')).toHaveCount(0);
  });

  test('a half-done count comes first, then below par and an old count; a line opens Inventory; Hide is remembered', async ({ page }) => {
    await open(page, [{ id: 'c1', counted_at: daysAgo(9), note: '', lines: [line(1)], sales: [] }], {
      date: '2026-12-26',
      note: '',
      entries: { bt: { full: '2', partial: 0, received: '' }, cam: { full: '1', partial: 0, received: '' } },
      changedAt: Date.now(),
    });
    const today = page.getByTestId('today');
    await expect(today.getByTestId('today-summary')).toHaveText('· 3 to look at, 1 now');
    const items = today.getByTestId('today-item');
    await expect(items.nth(0)).toHaveAttribute('data-tone', 'urgent');
    await expect(items.nth(0)).toContainText('A count is half done: 2 items counted');
    await expect(items.nth(1)).toContainText('1 below par: Buffalo Trace');
    await expect(items.nth(2)).toContainText('Last count was 9 days ago');

    await items.nth(1).click();
    await expect(page.getByTestId('view-inventory')).toHaveAttribute('aria-pressed', 'true');

    await today.getByTestId('today-toggle').click();
    await expect(items).toHaveCount(0);
    await openApp(page);
    await expect(page.getByTestId('today-toggle')).toHaveText('Show');
  });

  test('when nothing is waiting it says so', async ({ page }) => {
    await open(page, [{ id: 'c1', counted_at: daysAgo(1), note: '', lines: [line(3)], sales: [] }]);
    await expect(page.getByTestId('today-summary')).toHaveText('· all set');
    await expect(page.getByTestId('today-clear')).toBeVisible();
  });
});
