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

/** Puts a fake signed-in session into the browser (no real inbox needed). */
export async function signInAs(page: Page, email: string) {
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
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${ref}-auth-token`, JSON.stringify(session)],
  );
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
  await page.route(`https://${ref}.supabase.co/rest/v1/deliveries**`, async (route: Route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      const since = new URL(req.url()).searchParams.get('received_at')?.replace('gt.', '') ?? '';
      queries.push(since);
      return route.fulfill({ json: rows.filter((r) => r.received_at > since) });
    }
    if (req.method() === 'POST') {
      if (opts.refuse) {
        return route.fulfill({ status: 403, json: { code: '42501', message: 'new row violates row-level security policy for table "deliveries"' } });
      }
      for (const r of req.postDataJSON() as Omit<DeliveryRow, 'received_at'>[]) rows.push({ ...r, received_at: new Date().toISOString() });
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
