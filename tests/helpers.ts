import type { Page, Route } from '@playwright/test';
import fs from 'fs';
import nodePath from 'path';

/**
 * Waits until the page is interactive (React has "hydrated").
 * Typing before that can be lost, especially in Safari, which made tests flaky.
 */
export async function waitForApp(page: Page): Promise<void> {
  // "attached", not visible: visitors from Instagram first see the voice-count screen, with the
  // calculator hidden behind it.
  await page.locator('[data-hydrated="true"]').waitFor({ state: 'attached' });
}

/** Opens a page and waits until it's ready to use. */
export async function openApp(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await waitForApp(page);
}

/** Taps past the Instagram opening screen ("Or cost a drink"), as a visitor from Instagram would. */
export async function skipArrival(page: Page): Promise<void> {
  await page.getByTestId('arrival-skip').click();
  await page.getByTestId('sign-in-open').waitFor();
}

/**
 * An ISO time `n` days from now (negative: in the past). For mocked dates the app compares with the
 * clock, such as a Pro pass's end, so a test never expires on a calendar date.
 */
export function daysFromNow(n: number): string {
  return new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();
}

export function supabaseRef(): string | null {
  const fromEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let url = fromEnv;
  if (!url) {
    const envFile = nodePath.resolve(__dirname, '../.env.local');
    if (fs.existsSync(envFile)) {
      url = fs.readFileSync(envFile, 'utf8').match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)?.[1]?.trim();
    }
  }
  return url?.match(/^https:\/\/([^.]+)\.supabase\.co/)?.[1] ?? null;
}

/** The Supabase project ref from .env.local, or null when accounts aren't configured. */
export const ref = supabaseRef();

/** Searwise's address (NEXT_PUBLIC_SEARWISE_URL), from the environment or .env.local; null when the switch is off. */
export function searwiseUrl(): string | null {
  let url = process.env.NEXT_PUBLIC_SEARWISE_URL;
  if (!url) {
    const envFile = nodePath.resolve(__dirname, '../.env.local');
    if (fs.existsSync(envFile)) url = fs.readFileSync(envFile, 'utf8').match(/^NEXT_PUBLIC_SEARWISE_URL=(.+)$/m)?.[1]?.trim();
  }
  return url ? url.replace(/\/+$/, '') : null;
}

/**
 * Puts a fake signed-in session into the browser (no real inbox needed). The account has already
 * said it runs a bar (manager), unless `role` says otherwise (null: not asked yet).
 */
export async function signInAs(page: Page, email: string, opts: { role?: 'manager' | 'bartender' | null } = {}) {
  const role = opts.role === undefined ? 'manager' : opts.role;
  const session = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: '00000000-0000-0000-0000-000000000001',
      aud: 'authenticated',
      role: 'authenticated',
      email,
      app_metadata: { provider: 'email' },
      user_metadata: role ? { role } : {},
      created_at: new Date().toISOString(),
    },
  };
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${ref}-auth-token`, JSON.stringify(session)],
  );
  // One venue, already picked in this tab: tests start in the app, not on The Pass.
  // A test about venues or The Pass routes venues itself (the newest route wins) and clears the pick.
  await mockVenues(page, [{ ...TEST_VENUE }]);
  await page.addInitScript(() => window.sessionStorage.setItem('shakewise:venue-picked', '1'));
  // No Pro code, and no welcome email from tests (a test about either routes them itself).
  await page.route(`https://${ref}.supabase.co/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/welcome', (r) => r.fulfill({ json: { sent: false, reason: 'test' } }));
}

/** Every table answers with no rows, except venues (left to the venue fake, so a signed-in page has its venue). */
export async function mockEmptyTables(page: Page) {
  await mockVenues(page, [{ ...TEST_VENUE }]);
  await page.route(`https://${ref}.supabase.co/rest/v1/**`, (r) =>
    /\/rest\/v1\/venue(s|_members)/.test(r.request().url()) ? r.fallback() : r.fulfill({ json: [] }),
  );
}

/** The signed-in test account's id (signInAs). */
export const TEST_USER_ID = '00000000-0000-0000-0000-000000000001';

export const TEST_VENUE = {
  id: '99999999-9999-4999-8999-999999999999',
  // The owner: the signed-in test account, unless a team test says otherwise.
  user_id: TEST_USER_ID,
  name: 'Test Bar',
  last_view: null as string | null,
  last_active_at: null as string | null,
  created_at: '2026-01-01T00:00:00Z',
};

/**
 * A fake venues table: GET returns `venues`; adding, renaming, deleting and "last open" are kept in it.
 * `members` is the signed-in person's memberships in other people's venues (none by default).
 */
export async function mockVenues(page: Page, venues: (typeof TEST_VENUE)[], members: { venue_id: string; role: 'manager' | 'staff' }[] = []) {
  let next = 1;
  await page.route(`https://${ref}.supabase.co/rest/v1/venue_members**`, (route: Route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: members.map((m) => ({ ...m, user_id: TEST_USER_ID })) }) : route.fulfill({ status: 204 }),
  );
  await page.route(`https://${ref}.supabase.co/rest/v1/venues**`, async (route: Route) => {
    const req = route.request();
    const id = new URL(req.url()).searchParams.get('id')?.replace(/^eq\./, '');
    if (req.method() === 'GET') return route.fulfill({ json: venues });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { name: string };
      const venue = { ...TEST_VENUE, user_id: TEST_USER_ID, id: `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`, name: body.name, created_at: new Date().toISOString() };
      venues.push(venue);
      return route.fulfill({ status: 201, json: venue });
    }
    if (req.method() === 'PATCH') {
      const v = venues.find((x) => x.id === id);
      if (v) Object.assign(v, req.postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (req.method() === 'DELETE') {
      venues.splice(venues.findIndex((x) => x.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
}

/** A saved price-list row as the database returns it (beer and menu fields optional). */
export type Row = {
  id: string;
  name: string;
  category: string;
  type: string;
  size_ml: number;
  cost: number;
  format?: string;
  units_per_case?: number | null;
  menu_price?: number | null;
  pour_oz?: number | null;
  par?: number | null;
  non_alcoholic?: boolean;
};

/** A tiny fake of the price_items table: GET, insert, update and delete, kept in `rows`. */
export async function mockPriceItems(page: Page, rows: Row[]) {
  let next = 100;
  // Saving an invoice logs deliveries: an empty fake keeps every test off the real database.
  // A test that cares calls mockDeliveries afterwards, which takes over.
  await mockDeliveries(page, []);
  await page.route(`https://${ref}.supabase.co/rest/v1/price_items**`, async (route: Route) => {
    const req = route.request();
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const reply = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');

    if (req.method() === 'GET') return reply(rows);
    if (req.method() === 'POST') {
      const body = req.postDataJSON();
      // Several at once with their own ids (bottles from before signing in). Like the real
      // upsert with ignoreDuplicates, an id that's already there is skipped.
      if (Array.isArray(body)) {
        const added = (body as Row[]).filter((r) => !rows.some((x) => x.id === r.id));
        rows.push(...added);
        return reply(added);
      }
      const row = { id: `row-${next++}`, ...body } as Row;
      rows.push(row);
      return reply(single ? row : [row]);
    }
    if (req.method() === 'PATCH') {
      const row = rows.find((r) => r.id === id);
      // What the real database says when the row is gone (e.g. deleted on another device).
      if (!row) {
        return route.fulfill({
          status: 406,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'Cannot coerce the result to a single JSON object' }),
        });
      }
      Object.assign(row, req.postDataJSON());
      return reply(single ? row : [row]);
    }
    if (req.method() === 'DELETE') {
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    return route.continue();
  });
}

/** A delivery logged from a scanned invoice, as the database returns it. */
export type DeliveryRow = { price_item_id: string; units: number; vendor: string; received_at: string };

/**
 * A tiny fake of the deliveries table. GET answers with the rows after ?received_at=gt.<time>;
 * POST adds to `rows`. `refuse` fails the way the database does when Pro is required.
 */
export async function mockDeliveries(page: Page, rows: DeliveryRow[], opts: { refuse?: boolean } = {}) {
  const queries: string[] = [];
  // A saved invoice is also filed on the Invoices & sales tab: keep that off the real database too.
  await mockUploadHistory(page);
  await page.route(`https://${ref}.supabase.co/rest/v1/deliveries**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      // received_at=gt.<after>&received_at=lte.<up to>: the window between two counts.
      const filters = new URL(req.url()).searchParams.getAll('received_at');
      const after = filters.find((f) => f.startsWith('gt.'))?.slice(3) ?? '';
      const upTo = filters.find((f) => f.startsWith('lte.'))?.slice(4) ?? '\uffff';
      queries.push(`${after}..${upTo === '\uffff' ? '' : upTo}`);
      return route.fulfill({ json: rows.filter((r) => r.received_at > after && r.received_at <= upTo) });
    }
    if (req.method() === 'POST') {
      if (opts.refuse) {
        return route.fulfill({ status: 403, json: { code: '42501', message: 'new row violates row-level security policy for table "deliveries"' } });
      }
      for (const r of req.postDataJSON() as (Omit<DeliveryRow, 'received_at'> & { received_at?: string })[]) rows.push({ ...r, received_at: r.received_at ?? new Date().toISOString() });
      return route.fulfill({ status: 201, body: '' });
    }
    return route.fulfill({ status: 204 });
  });
  return queries;
}

/** A saved inventory count as the database returns it. */
export type CountRow = { id: string; counted_at: string; note: string; lines: unknown[]; sales: unknown[]; created_at?: string };

/**
 * A tiny fake of the inventory_counts table: list, add, update and delete, kept in `rows`.
 * `refuse` makes saving fail the way the database does when Pro is required.
 */
export async function mockInventory(page: Page, rows: CountRow[], opts: { refuse?: boolean } = {}) {
  let next = 1;
  // A count in progress autosaves to the account: an empty fake keeps every test off the real database.
  // A test that cares calls mockCountDrafts afterwards, which takes over.
  await mockCountDrafts(page);
  await mockUploadHistory(page);
  await mockWaste(page);
  await page.route(`https://${ref}.supabase.co/rest/v1/inventory_counts**`, async (route: Route) => {
    const req = route.request();
    const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'GET') return reply([...rows].sort((a, b) => b.counted_at.localeCompare(a.counted_at)));
    if ((req.method() === 'POST' || req.method() === 'PATCH') && opts.refuse) {
      return reply({ code: '42501', message: 'new row violates row-level security policy for table "inventory_counts"' }, 403);
    }
    if (req.method() === 'POST') {
      const row = { id: `count-${next++}`, ...(req.postDataJSON() as Omit<CountRow, 'id'>) };
      rows.push(row);
      return reply(row);
    }
    if (req.method() === 'PATCH') {
      const row = rows.find((r) => r.id === id)!;
      Object.assign(row, req.postDataJSON());
      return reply(row);
    }
    if (req.method() === 'DELETE') {
      rows.splice(rows.findIndex((r) => r.id === id), 1);
      return route.fulfill({ status: 204 });
    }
    return route.continue();
  });
}

/**
 * Answers Supabase's "update my account" (the manager / bartender choice) like the real one:
 * the metadata sent is merged in and the user comes back. Returns what was sent.
 */
export async function mockUserUpdate(page: Page, email = 'owner@testbar.com', start: Record<string, unknown> = {}) {
  const sent: Record<string, unknown>[] = [];
  const metadata = { ...start };
  await page.route(`https://${ref}.supabase.co/auth/v1/user**`, async (route: Route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { data?: Record<string, unknown> };
      sent.push(body.data ?? {});
      Object.assign(metadata, body.data);
    }
    return route.fulfill({
      json: { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: metadata, created_at: new Date().toISOString() },
    });
  });
  return sent;
}

/** What the count_drafts fake was asked to do: each saved draft, and each delete. */
export type DraftCalls = { saved: Record<string, unknown>[]; deleted: number };

/**
 * A tiny fake of count_drafts (a count in progress, autosaved to the account): one row for the
 * test account and venue. `start` is a draft already in the account, as if typed on another phone.
 */
export async function mockCountDrafts(page: Page, start: Record<string, unknown> | null = null): Promise<DraftCalls> {
  let row = start;
  const calls: DraftCalls = { saved: [], deleted: 0 };
  await page.route(`https://${ref}.supabase.co/rest/v1/count_drafts**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: row ? [{ draft: row }] : [] });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { draft: Record<string, unknown> };
      row = body.draft;
      calls.saved.push(body.draft);
      return route.fulfill({ status: 201, body: '' });
    }
    if (req.method() === 'DELETE') {
      row = null;
      calls.deleted += 1;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
  return calls;
}

/** An invoice or sales report as the upload_history table returns it. */
export type UploadRow = {
  id: string;
  kind: 'invoice' | 'sales';
  doc_date: string;
  date_from: string | null;
  vendor: string;
  file_name: string;
  total: number;
  quantity: number;
  lines: { name: string; quantity: number; price: number | null; amount: number | null }[];
  created_at: string;
  user_id: string | null;
  /** The date printed on an invoice. */
  invoice_date?: string | null;
  /** Set on ones read back from before the tab existed: deliveries:… or count:… */
  source_key?: string | null;
};

/**
 * A tiny fake of the upload_history table (Invoices & sales): GET lists `rows`, POST files one
 * (kept in `rows` and in the returned list), PATCH ?id=eq.<id> fixes an invoice date, DELETE ?id=eq.<id> removes one.
 */
export async function mockUploadHistory(page: Page, rows: UploadRow[] = []): Promise<Record<string, unknown>[]> {
  const posted: Record<string, unknown>[] = [];
  let next = 1;
  await page.route(`https://${ref}.supabase.co/rest/v1/upload_history**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: [...rows].sort((a, b) => b.doc_date.localeCompare(a.doc_date)) });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posted.push(body);
      rows.push({ id: `upload-${next++}`, created_at: new Date().toISOString(), user_id: TEST_USER_ID, date_from: null, vendor: '', file_name: '', ...(body as object) } as UploadRow);
      return route.fulfill({ status: 201, body: '' });
    }
    if (req.method() === 'PATCH') {
      // Fixing an invoice date: refiled under it, or its upload day when cleared (as the database does).
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      const row = rows.find((r) => r.id === id);
      if (!row) return route.fulfill({ json: [] });
      const { invoice_date } = req.postDataJSON() as { invoice_date: string | null };
      row.invoice_date = invoice_date;
      row.doc_date = invoice_date ?? row.created_at.slice(0, 10);
      return route.fulfill({ json: [{ doc_date: row.doc_date, invoice_date: row.invoice_date }] });
    }
    if (req.method() === 'DELETE') {
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      const at = rows.findIndex((r) => r.id === id);
      if (at >= 0) rows.splice(at, 1);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
  return posted;
}

/** A waste_log row as the table returns it. */
export type WasteRow = {
  id: string;
  price_item_id: string;
  amount: number;
  unit_cost: number;
  reason: 'kitchen' | 'spill' | 'broken' | 'spoiled' | 'comp' | 'other';
  note: string;
  logged_at: string;
  created_at: string;
  user_id: string | null;
};

/** A tiny fake of the waste_log table: GET lists `rows`, POST logs one (also returned), DELETE ?id=eq.<id> removes one. */
export async function mockWaste(page: Page, rows: WasteRow[] = []): Promise<Record<string, unknown>[]> {
  const posted: Record<string, unknown>[] = [];
  let next = 1;
  await page.route(`https://${ref}.supabase.co/rest/v1/waste_log**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: [...rows].sort((a, b) => b.logged_at.localeCompare(a.logged_at)) });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posted.push(body);
      rows.push({ id: `waste-${next++}`, created_at: new Date().toISOString(), user_id: TEST_USER_ID, note: '', ...(body as object) } as WasteRow);
      return route.fulfill({ status: 201, body: '' });
    }
    if (req.method() === 'DELETE') {
      const id = new URL(req.url()).searchParams.get('id')?.replace('eq.', '');
      const at = rows.findIndex((r) => r.id === id);
      if (at >= 0) rows.splice(at, 1);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 204 });
  });
  return posted;
}
