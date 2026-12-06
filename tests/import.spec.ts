import { test, expect, type Page } from '@playwright/test';
import writeExcelFile from 'write-excel-file/universal';
import { TEST_VENUE, mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/**
 * Import your bottle list (Pro, shown to everyone), tested without calling the AI:
 * /api/bottles/import is answered by a mock that returns what Claude would read off a bar's sheet.
 */

const line = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  units_per_case: null,
  cost: 27.75,
  quantity: null,
  note: '',
  include: true,
  ...extra,
});

const READ = {
  vendor: '',
  invoiceDate: '',
  skippedRows: 0,
  unreadParts: 0,
  lines: [
    line('a', 'Buffalo Trace', { cost: 28.25 }),
    line('b', "Tito's Handmade Vodka", { type: 'Vodka', size_ml: 1750, cost: 32.5 }),
    // Read as a spirit by mistake: you fix it in the review.
    line('c', 'Kim Crawford Sauvignon Blanc', { type: '', cost: 11 }),
    line('d', 'Hendrick’s Gin', { type: 'Gin', size_ml: null, include: false, note: 'size not shown' }),
  ],
};

const SUBSCRIPTION = [{ user_id: '00000000-0000-0000-0000-000000000001', venue_id: TEST_VENUE.id, status: 'active', cancel_at_period_end: false, current_period_end: null, cancel_at: null }];

type Sent = { fields: Record<string, string>; hasFile: boolean };

/** Pulls the plain form fields out of a multipart body, to check what the browser sent. */
function formFields(body: Buffer | null, contentType: string): Sent {
  const boundary = contentType.split('boundary=')[1];
  const fields: Record<string, string> = {};
  let hasFile = false;
  if (!body || !boundary) return { fields, hasFile };
  for (const part of body.toString('utf8').split(`--${boundary}`)) {
    const name = part.match(/name="([^"]+)"/)?.[1];
    if (!name) continue;
    if (/filename="/.test(part)) hasFile = true;
    // Browsers send line breaks in form fields as \r\n; the server reads both kinds the same.
    else fields[name] = part.slice(part.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, '').replace(/\r\n/g, '\n');
  }
  return { fields, hasFile };
}

async function setup(
  page: Page,
  rows: Row[],
  opts: { reply?: { status?: number; json: unknown }; billing?: boolean; subscription?: unknown[] } = {},
) {
  const sent: Sent[] = [];
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, rows);
  await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) => r.fulfill({ json: [] }));
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) => r.fulfill({ json: opts.subscription ?? [] }));
  await page.route('**/api/bottles/import', (route) => {
    sent.push(formFields(route.request().postDataBuffer(), route.request().headers()['content-type'] ?? ''));
    const reply = opts.reply ?? { json: READ };
    return route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  await openApp(page, opts.billing ? '/?billing=preview' : '/');
  await page.getByTestId('import-open').click();
  return sent;
}

const bottle = (page: Page, name: string) => page.getByTestId('import-line').filter({ has: page.locator(`input[value="${name}"]`) });

async function backBarXlsx(): Promise<Buffer> {
  const blob = await writeExcelFile(
    [
      [{ value: 'Item' }, { value: 'Size' }, { value: 'Bottle cost' }, { value: 'Menu price' }],
      [{ value: 'Buffalo Trace' }, { value: '750ml' }, { value: 28.25, type: Number }, { value: 12, type: Number }],
      [{ value: 'Tito’s' }, { value: '1.75L' }, { value: 32.5, type: Number }, { value: 10, type: Number }],
    ],
    { sheet: 'Spirits' },
  ).toBlob();
  return Buffer.from(await blob.arrayBuffer());
}

test.describe('Import your bottle list', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  const myList = (): Row[] => [
    { id: 'bt', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, menu_price: 9 },
  ];

  test('an Excel sheet is read in the browser, reviewed, fixed and saved', async ({ page }) => {
    const rows = myList();
    const sent = await setup(page, rows);
    await expect(page.getByTestId('import-dialog')).toContainText('Import your bottle list');
    await page.getByTestId('import-file').setInputFiles({
      name: 'back bar.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await backBarXlsx(),
    });

    await expect(page.getByTestId('import-review-summary')).toContainText('back bar.xlsx · 4 bottles');
    // The spreadsheet went up as text, every row with its headings, not as the file itself.
    expect(sent).toHaveLength(1);
    expect(sent[0].hasFile).toBe(false);
    expect(sent[0].fields.name).toBe('back bar.xlsx');
    expect(sent[0].fields.text).toBe(
      '## Sheet: Spirits\nItem,Size,Bottle cost,Menu price\nBuffalo Trace,750ml,28.25,12\nTito’s,1.75L,32.5,10',
    );

    await expect(bottle(page, 'Buffalo Trace').getByTestId('import-line-match')).toHaveText('Updates your Buffalo Trace: $26.50 → $28.25');
    await expect(bottle(page, "Tito's Handmade Vodka").getByTestId('import-line-match')).toHaveText('New bottle');
    await expect(bottle(page, 'Hendrick’s Gin').getByTestId('import-line-note')).toHaveText('Check: size not shown');
    await expect(bottle(page, 'Hendrick’s Gin').getByTestId('import-line-include')).not.toBeChecked();

    // Fix what was read wrong: the wine's category and type, and the gin's missing size.
    const wine = bottle(page, 'Kim Crawford Sauvignon Blanc');
    await wine.getByLabel('Line 3 category').selectOption('wine');
    await wine.getByLabel('Line 3 type').fill('White');
    const gin = bottle(page, 'Hendrick’s Gin');
    await gin.getByLabel('Line 4 size').fill('1000');
    await gin.getByTestId('import-line-include').check();

    await expect(page.getByTestId('import-save')).toHaveText('Save 4 to my price list');
    await page.getByTestId('import-save').click();
    await expect(page.getByTestId('import-summary')).toHaveText('Saved 4 to your price list: 3 new, 1 price update.');

    expect(rows.find((r) => r.id === 'bt')).toMatchObject({ name: 'Buffalo Trace', cost: 28.25, menu_price: 9 });
    expect(rows.find((r) => r.name === 'Kim Crawford Sauvignon Blanc')).toMatchObject({ category: 'wine', type: 'White', cost: 11 });
    expect(rows.find((r) => r.name === 'Hendrick’s Gin')).toMatchObject({ size_ml: 1000, cost: 27.75 });
    expect(rows).toHaveLength(4);
    await expect(page.getByTestId('import-done')).toContainText('Import another list');
  });

  test('a keg with no size gets one tap: pick 1/6 barrel, tick, save', async ({ page }) => {
    const rows: Row[] = [];
    await setup(page, rows, {
      reply: {
        json: {
          ...READ,
          lines: [line('k', 'Lagunitas IPA', { category: 'beer', type: 'IPA', format: 'keg', size_ml: null, cost: 98, include: false, note: 'Pick the keg size: 1/2, 1/4 or 1/6 barrel.' })],
        },
      },
    });
    await page.getByTestId('import-file').setInputFiles({ name: 'beer.csv', mimeType: 'text/csv', buffer: Buffer.from('Beer,Pack,Cost\nLagunitas IPA,1/6 bbl,98\n') });
    const keg = bottle(page, 'Lagunitas IPA');
    await expect(keg.getByTestId('import-line-note')).toHaveText('Check: Pick the keg size: 1/2, 1/4 or 1/6 barrel.');
    await keg.getByRole('button', { name: '1/6 barrel' }).click();
    await expect(keg.getByRole('button', { name: '1/6 barrel' })).toHaveAttribute('aria-pressed', 'true');
    await keg.getByTestId('import-line-include').check();
    await page.getByTestId('import-save').click();
    await expect(page.getByTestId('import-summary')).toHaveText('Saved 1 to your price list: 1 new.');
    expect(rows[0]).toMatchObject({ name: 'Lagunitas IPA', category: 'beer', format: 'keg', cost: 98 });
    expect(rows[0].size_ml).toBeCloseTo(19532.72, 1);
  });

  test('switching a beer to Keg clears a can size so a keg size is picked', async ({ page }) => {
    await setup(page, [], {
      reply: { json: { ...READ, lines: [line('m', 'Modelo Especial', { category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 })] } },
    });
    await page.getByTestId('import-file').setInputFiles({ name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('Beer\nModelo\n') });
    const beer = bottle(page, 'Modelo Especial');
    await expect(beer.getByTestId('import-line-keg')).toHaveCount(0);
    await beer.getByLabel('Line 1 bought as').selectOption('keg');
    await expect(beer.getByLabel('Line 1 size')).toHaveValue('');
    await expect(beer.getByTestId('import-line-keg')).toHaveCount(3);
  });

  test('a CSV goes up as the same text', async ({ page }) => {
    const sent = await setup(page, []);
    await page.getByTestId('import-file').setInputFiles({
      name: 'order guide.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Item,Cost\r\nBuffalo Trace,28.25\r\n,,\r\n'),
    });
    await expect(page.getByTestId('import-review')).toBeVisible();
    expect(sent[0].fields.text).toBe('## Sheet: order guide\nItem,Cost\nBuffalo Trace,28.25');
  });

  test('a PDF goes up as the file', async ({ page }) => {
    const sent = await setup(page, []);
    await page.getByTestId('import-file').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 list') });
    await expect(page.getByTestId('import-review-summary')).toContainText('list.pdf · 4 bottles');
    expect(sent[0].hasFile).toBe(true);
    expect(sent[0].fields.text).toBeUndefined();
  });

  test('a shared Google Sheet link is read', async ({ page }) => {
    const sent = await setup(page, []);
    const link = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0';
    await page.getByTestId('import-link').fill(link);
    await page.getByTestId('import-link').press('Enter');
    await expect(page.getByTestId('import-review-summary')).toContainText('Your Google Sheet · 4 bottles');
    expect(sent[0].fields.url).toBe(link);
  });

  test('a link that is not a Google Sheet or Doc is explained before anything is sent', async ({ page }) => {
    const sent = await setup(page, []);
    await page.getByTestId('import-link').fill('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/view');
    await page.getByTestId('import-link-submit').click();
    await expect(page.getByTestId('import-error')).toContainText('That’s a Google Drive file link.');
    expect(sent).toHaveLength(0);
  });

  test('a Google file that is not shared says how to share it', async ({ page }) => {
    await setup(page, [], {
      reply: {
        status: 403,
        json: { error: 'Shakewise couldn’t open that link. In Google, click Share → General access → “Anyone with the link” (Viewer), then try again. Or download it and upload the file.' },
      },
    });
    await page.getByTestId('import-link').fill('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit');
    await page.getByTestId('import-link-submit').click();
    await expect(page.getByTestId('import-error')).toContainText('“Anyone with the link”');
  });

  test('an old .xls or a Word file is turned away with what to do instead', async ({ page }) => {
    const sent = await setup(page, []);
    await page.getByTestId('import-file').setInputFiles({ name: 'inventory.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('old') });
    await expect(page.getByTestId('import-error')).toContainText('Save As → Excel Workbook (.xlsx) or CSV');
    await page.getByTestId('import-file').setInputFiles({ name: 'notes.docx', mimeType: 'application/msword', buffer: Buffer.from('doc') });
    await expect(page.getByTestId('import-error')).toContainText('Use an Excel file (.xlsx), a CSV, a PDF, or a photo.');
    expect(sent).toHaveLength(0);
  });

  test('a broken Excel file is explained, and nothing is sent', async ({ page }) => {
    const sent = await setup(page, []);
    await page.getByTestId('import-file').setInputFiles({
      name: 'broken.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from('not really a spreadsheet'),
    });
    await expect(page.getByTestId('import-error')).toHaveText('That Excel file couldn’t be opened. Try saving it again, or export it as CSV.');
    expect(sent).toHaveLength(0);
  });

  test('a very long list says which rows were not read', async ({ page }) => {
    await setup(page, [], { reply: { json: { ...READ, skippedRows: 42, unreadParts: 1 } } });
    await page.getByTestId('import-file').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from('Item\nA\n') });
    await expect(page.getByTestId('import-skipped')).toContainText('Only the first 1,000 rows were read (42 more not read)');
    await expect(page.getByTestId('import-unread')).toContainText('About 80 rows couldn');
  });

  test('beta: no lock, the Pro tag still shows', async ({ page }) => {
    await setup(page, []);
    await expect(page.getByTestId('import-open')).toContainText('Pro');
    await expect(page.getByTestId('import-choose')).toBeVisible();
    await expect(page.getByTestId('import-locked')).toHaveCount(0);
  });

  test('billing on, not Pro: the dialog explains and offers Upgrade instead of a file picker', async ({ page }) => {
    const sent = await setup(page, [], { billing: true });
    let checkout = false;
    await page.route('**/api/billing/checkout', (r) => {
      checkout = true;
      return r.fulfill({ json: { url: '/?checkout=test' } });
    });
    await expect(page.getByTestId('import-locked')).toContainText('Importing a bottle list is part of Shakewise Pro.');
    await expect(page.getByTestId('import-choose')).toHaveCount(0);
    await expect(page.getByTestId('import-link')).toHaveCount(0);
    await page.getByTestId('import-upgrade').click();
    await expect.poll(() => checkout).toBe(true);
    expect(sent).toHaveLength(0);
  });

  test('billing on, with Pro: importing works', async ({ page }) => {
    await setup(page, [], { billing: true, subscription: SUBSCRIPTION });
    await page.getByTestId('import-file').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByTestId('import-review')).toBeVisible();
  });

  test('if the server says Pro is needed (the plan changed), the lock is shown', async ({ page }) => {
    await setup(page, [], { reply: { status: 402, json: { error: 'Importing a bottle list is part of Shakewise Pro.' } } });
    await page.getByTestId('import-file').setInputFiles({ name: 'list.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await expect(page.getByTestId('import-locked')).toBeVisible();
    await expect(page.getByTestId('import-error')).toHaveCount(0);
  });

  test('scanning an invoice still works the same next to it', async ({ page }) => {
    await setup(page, []);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('invoice-open').click();
    await expect(page.getByTestId('invoice-dialog')).toContainText('Scan an invoice');
    await expect(page.getByTestId('invoice-link')).toHaveCount(0);
  });

  test('signed out, the button is shown with its Pro tag, and the dialog opens asking for an email (a tap that changed only the header lost a visitor)', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('import-open')).toContainText('Import bottle list');
    await expect(page.getByTestId('import-open')).toContainText('Pro');
    await page.getByTestId('import-open').click();
    await expect(page.getByTestId('import-dialog')).toContainText('Import your bottle list');
    await expect(page.getByTestId('import-signed-out')).toContainText('Sign in to import your bottle list.');
    await expect(page.getByTestId('import-sign-in-email')).toBeFocused();
    await expect(page.getByTestId('import-choose')).toHaveCount(0);
    await expect(page.getByTestId('import-link')).toHaveCount(0);
    // The header's own sign-in button is left alone.
    await expect(page.getByTestId('sign-in-open')).toBeVisible();
  });

  test('importing requires signing in', async ({ request }) => {
    const res = await request.post('/api/bottles/import', { multipart: { text: '## Sheet: S\nItem\nBuffalo Trace' } });
    expect([401, 503]).toContain(res.status()); // 503 until the AI key is added
    expect((await res.json()).error).toBeTruthy();
  });
});
