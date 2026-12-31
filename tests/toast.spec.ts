import { test, expect, type Page, type Route } from '@playwright/test';
import { mockEmptyTables, mockInventory, mockPriceItems, mockVenues, openApp, ref, signInAs, TEST_VENUE, type CountRow, type Row } from './helpers';

/**
 * Connect Toast: the owner or a Manager pastes the venue's read-only Toast API credentials in its
 * settings on The Pass (checked with Toast on the server, mocked here), and a count's sales are
 * pulled from Toast into the same review as an uploaded report.
 */

const GUID = '4622e7a9-b4be-3fef-9220-b3dad273e0b4';
const CONNECTED = {
  api_host: 'https://ws-api.toasttab.com',
  client_id: 'client-abc',
  restaurant_guid: GUID,
  restaurant_name: 'Legacy Bar',
  created_at: '2026-12-20T15:00:00.000Z',
  last_pull_at: null,
  last_error: '',
};

/** The venue's row in toast_connections (what its team may read). */
async function mockConnection(page: Page, row: () => Record<string, unknown> | null) {
  await page.route(`https://${ref}.supabase.co/rest/v1/toast_connections**`, (r: Route) => {
    const v = row();
    return r.fulfill({ json: v ? [v] : [] });
  });
}

test.describe('Connect Toast, in venue settings', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('the owner pastes the credentials, Toast checks them, and the venue shows connected', async ({ page }) => {
    await signInAs(page, 'me@testbar.com');
    await mockEmptyTables(page);
    await mockVenues(page, [{ ...TEST_VENUE, name: 'My venue' }], []);
    await page.addInitScript(() => window.sessionStorage.removeItem('shakewise:venue-picked'));
    let saved = false;
    await mockConnection(page, () => (saved ? CONNECTED : null));
    const sent: Record<string, string>[] = [];
    await page.route('**/api/toast', async (route) => {
      const req = route.request();
      expect(req.headers()['x-shakewise-venue']).toBe(TEST_VENUE.id);
      sent.push(req.postDataJSON());
      if (sent.length === 1) return route.fulfill({ status: 400, json: { error: "Toast didn't accept that client ID and secret. Copy them again from Toast Web." } });
      saved = true;
      return route.fulfill({ json: { connected: true, restaurantName: 'Legacy Bar' } });
    });

    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('venue-card-edit').first().click();
    const toast = page.getByTestId('toast-connect');
    await expect(toast).toContainText('On Toast?');
    await toast.getByTestId('toast-open').click();
    await expect(toast.getByTestId('toast-host')).toHaveValue('https://ws-api.toasttab.com');
    await expect(toast.getByTestId('toast-client-secret')).toHaveAttribute('type', 'password');
    await toast.getByTestId('toast-client-id').fill('client-abc');
    await toast.getByTestId('toast-client-secret').fill('wrong-secret');
    await toast.getByTestId('toast-guid').fill(GUID);
    await toast.getByTestId('toast-save').click();
    await expect(toast.getByTestId('toast-error')).toHaveText("Toast didn't accept that client ID and secret. Copy them again from Toast Web.");

    await toast.getByTestId('toast-client-secret').fill('right-secret');
    await toast.getByTestId('toast-save').click();
    await expect(toast.getByTestId('toast-status')).toContainText('Connected to Legacy Bar since Dec 20, 2026');
    await expect(toast.getByTestId('toast-status')).toContainText('No sales pulled yet');
    expect(sent[1]).toEqual({ apiHost: 'https://ws-api.toasttab.com', clientId: 'client-abc', clientSecret: 'right-secret', restaurantGuid: GUID });
    // The secret is never shown again.
    await expect(toast.getByTestId('toast-form')).toHaveCount(0);
    await expect(page.getByText('right-secret')).toHaveCount(0);
  });

  test('disconnecting asks first, then removes it', async ({ page }) => {
    await signInAs(page, 'me@testbar.com');
    await mockEmptyTables(page);
    await mockVenues(page, [{ ...TEST_VENUE, name: 'My venue' }], []);
    await page.addInitScript(() => window.sessionStorage.removeItem('shakewise:venue-picked'));
    let connected = true;
    await mockConnection(page, () => (connected ? { ...CONNECTED, last_error: "Toast says too many requests. Wait a minute and try again." } : null));
    let deleted = 0;
    await page.route('**/api/toast', async (route) => {
      if (route.request().method() === 'DELETE') {
        deleted += 1;
        connected = false;
        return route.fulfill({ json: { connected: false } });
      }
      return route.fulfill({ status: 405, json: {} });
    });
    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('venue-card-edit').first().click();
    const toast = page.getByTestId('toast-connect');
    await expect(toast.getByTestId('toast-last-error')).toContainText('too many requests');
    await toast.getByTestId('toast-disconnect').click();
    expect(deleted).toBe(0);
    await toast.getByTestId('toast-disconnect-confirm').click();
    await expect(toast).toContainText('On Toast?');
    expect(deleted).toBe(1);
  });
});

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31 },
];
const line = (full: number) => ({ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full, partial: 0, received: 0 });
// Counted in the morning (10:00 local), before service: the period's sales are Dec 1 to Dec 14.
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10, 0, 0).toISOString();
const counts = (): CountRow[] => [
  { id: 'prev', counted_at: local(2026, 12, 1), note: '', lines: [line(5)], sales: [] },
  { id: 'latest', counted_at: local(2026, 12, 15), note: '', lines: [line(3)], sales: [] },
];

test.describe('Pull from Toast, for a count', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  async function toCount(page: Page, connected: boolean) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, bar());
    await mockInventory(page, counts());
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await mockConnection(page, () => (connected ? CONNECTED : null));
    await openApp(page);
    await page.getByTestId('view-inventory').click();
    await page.getByTestId('count-history-row').first().click();
    await page.getByTestId('sales-upload').waitFor();
  }

  test("the count's business days are filled in; Toast's items go through the same review", async ({ page }) => {
    const pulls: { from: string; to: string }[] = [];
    let readText = '';
    await page.route('**/api/toast/sales', async (route) => {
      pulls.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          text: 'Toast item sales, business dates 2026-12-01 to 2026-12-14\nItem,Quantity sold\nBT Neat,18\nCampari Soda,7',
          items: [{ name: 'BT Neat', sold: 18 }, { name: 'Campari Soda', sold: 7 }],
          orders: 22,
          days: 14,
          from: '2026-12-01',
          to: '2026-12-14',
        },
      });
    });
    await page.route('**/api/sales/read', async (route) => {
      const raw = route.request().postDataBuffer()?.toString('utf8') ?? '';
      readText = raw.match(/name="text"\r\n\r\n([\s\S]*?)\r\n--/)?.[1]?.replace(/\r\n/g, '\n') ?? '';
      return route.fulfill({
        json: {
          lines: [
            { id: 'a', name: 'BT Neat', sold: 18, match: 'item:bt', note: '' },
            { id: 'b', name: 'Campari Soda', sold: 7, match: 'item:cam', note: '' },
          ],
        },
      });
    });
    await toCount(page, true);
    const pull = page.getByTestId('toast-pull');
    await expect(pull).toContainText('Or pull it from Toast (Legacy Bar)');
    await expect(pull.getByTestId('toast-pull-from')).toHaveValue('2026-12-01');
    await expect(pull.getByTestId('toast-pull-to')).toHaveValue('2026-12-14');
    await pull.getByTestId('toast-pull-go').click();
    await expect(page.getByTestId('sales-review-summary')).toContainText('2 items on the report, 2 matched to your drinks');
    await expect(page.getByTestId('sales-review-dates')).toContainText('Dec 1');
    expect(pulls).toEqual([{ from: '2026-12-01', to: '2026-12-14' }]);
    expect(readText).toContain('BT Neat,18');
  });

  test("Toast's refusal is shown as it is; nothing to review", async ({ page }) => {
    await page.route('**/api/toast/sales', (route) =>
      route.fulfill({ status: 403, json: { error: "Toast won't share this location's orders with these credentials. In Toast Web, check the credentials include this location and the orders scope." } }),
    );
    await toCount(page, true);
    await page.getByTestId('toast-pull-go').click();
    await expect(page.getByTestId('sales-upload-error')).toContainText("Toast won't share this location's orders");
    await expect(page.getByTestId('sales-review')).toHaveCount(0);
  });

  test('not connected: only the upload, no Toast box', async ({ page }) => {
    await toCount(page, false);
    await expect(page.getByTestId('toast-pull')).toHaveCount(0);
  });
});
