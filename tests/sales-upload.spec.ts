import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type CountRow, type Row } from './helpers';

/**
 * POS sales upload (Inventory, Pro): the product-mix report is read by the AI (mocked here),
 * matched to your drinks, checked by you, and fills in "Drinks sold" for variance.
 */

const bar = (): Row[] => [
  { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 27 },
  { id: 'cam', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31 },
];

const last: CountRow = {
  id: 'prev',
  counted_at: '2026-11-24T17:00:00.000Z',
  note: '',
  lines: [{ itemId: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 27, full: 3, partial: 0, received: 0 }],
  sales: [],
};

type Sent = { drinks: { key: string; name: string }[]; text: string | null; hasFile: boolean };

async function toSales(page: Page, reply: { status?: number; json: unknown }) {
  const sent: Sent[] = [];
  const counts = [structuredClone(last)];
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, counts);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/sales/read', async (route) => {
    const req = route.request();
    const raw = req.postDataBuffer()?.toString('utf8') ?? '';
    const field = (name: string) => raw.match(new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`))?.[1] ?? null;
    sent.push({ drinks: JSON.parse(field('drinks') ?? '[]'), text: field('text')?.replace(/\r\n/g, '\n') ?? null, hasFile: /filename="/.test(raw) });
    return route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  await openApp(page);
  await page.getByTestId('view-inventory').click();
  await page.getByTestId('inventory-start').click();
  await page.locator('[data-testid="count-row"][data-item="Buffalo Trace"]').getByTestId('count-full').fill('1');
  await page.getByTestId('count-save').click();
  await page.getByTestId('sales-upload').waitFor();
  return { sent, counts };
}

const CSV = { name: 'product-mix.csv', mimeType: 'text/csv', buffer: Buffer.from('Item,Qty Sold,Net Sales\nBT NEAT,20,$240.00\nBT Rocks,5,$60.00\nWings,30,$390.00\nCampari Soda,9,$90.00\n') };

test.describe('POS sales upload', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('a CSV report is read, matched, checked, and fills in drinks sold', async ({ page }) => {
    const { sent, counts } = await toSales(page, {
      json: {
        lines: [
          { id: 'a', name: 'BT NEAT', sold: 20, match: 'item:bt', note: '' },
          { id: 'b', name: 'BT Rocks', sold: 5, match: 'item:bt', note: '' },
          { id: 'c', name: 'Campari Soda', sold: 9, match: '', note: 'not sure which drink' },
        ],
      },
    });
    await page.getByTestId('sales-upload-file').setInputFiles(CSV);
    await expect(page.getByTestId('sales-review-summary')).toContainText('3 items on the report, 2 matched to your drinks');

    // The spreadsheet went up as text, with the drinks to match against.
    expect(sent[0].hasFile).toBe(false);
    expect(sent[0].text).toContain('BT NEAT,20,$240.00');
    expect(sent[0].drinks.map((d) => d.key)).toEqual(['item:bt', 'item:cam']);
    await expect(page.getByTestId('sales-review-line').nth(2)).toContainText('Check: not sure which drink');
    // Fix the one the AI left: Campari Soda is the Campari pour.
    await page.getByLabel('Report line 3 is').selectOption('item:cam');
    await expect(page.getByTestId('sales-review-totals')).toHaveText('Buffalo Trace: 25 · Campari: 9');
    await page.getByTestId('sales-review-apply').click();

    await expect(page.getByLabel('Buffalo Trace sold')).toHaveValue('25');
    await expect(page.getByLabel('Campari sold')).toHaveValue('9');
    await page.getByTestId('sales-save').click();
    await expect(page.getByTestId('sales-status')).toHaveText('Saved. Variance below is updated.');
    expect(counts.find((c) => c.id !== 'prev')?.sales).toEqual([
      { key: 'item:bt', name: 'Buffalo Trace', sold: 25 },
      { key: 'item:cam', name: 'Campari', sold: 9 },
    ]);
  });

  test('a match the AI invented is never used', async ({ page }) => {
    await toSales(page, { json: { lines: [{ id: 'a', name: 'Mystery', sold: 4, match: 'item:someone-elses', note: '' }] } });
    await page.getByTestId('sales-upload-file').setInputFiles(CSV);
    await expect(page.getByLabel('Report line 1 is')).toHaveValue('');
    await expect(page.getByTestId('sales-review-apply')).toHaveText('Fill in 0 drinks sold');
  });

  test('a PDF goes up as the file; a failed read says why and keeps typing possible', async ({ page }) => {
    const { sent } = await toSales(page, { status: 502, json: { error: "Couldn't read that report. Try the Excel or CSV export, or type the drinks sold in." } });
    await page.getByTestId('sales-upload-file').setInputFiles({ name: 'pmix.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByTestId('sales-upload-error')).toContainText("Couldn't read that report.");
    expect(sent[0].hasFile).toBe(true);
    await expect(page.getByLabel('Buffalo Trace sold')).toBeEditable();
  });

  test('a Word file is turned away before anything is sent', async ({ page }) => {
    const { sent } = await toSales(page, { json: { lines: [] } });
    await page.getByTestId('sales-upload-file').setInputFiles({ name: 'notes.docx', mimeType: 'application/msword', buffer: Buffer.from('x') });
    await expect(page.getByTestId('sales-upload-error')).toContainText('Excel (.xlsx), CSV or PDF');
    expect(sent).toHaveLength(0);
  });

  test('reading a sales report requires signing in', async ({ request }) => {
    const res = await request.post('/api/sales/read', { multipart: { drinks: '[]', text: 'Item,Qty\nOF,3' } });
    expect([401, 503]).toContain(res.status());
    expect((await res.json()).error).toBeTruthy();
  });
});
