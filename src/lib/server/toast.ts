import type { SupabaseClient } from '@supabase/supabase-js';
import { businessDays, salesReportText, tallyOrders, type ToastOrder } from '../toast';

/**
 * Talking to Toast for one venue: sign in with its read-only API credentials (machine client),
 * then read its orders a business day at a time. The credentials come from toast_credentials
 * (Supabase Vault); they never reach the browser.
 */

export class ToastError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export interface ToastCredentials {
  apiHost: string;
  clientId: string;
  clientSecret: string;
  restaurantGuid: string;
}

/** Toast allows about 5 orders requests a second per location; stay under it. */
const ORDERS_GAP_MS = 250;
const PAGE_SIZE = 100;
/** A runaway guard: no business day has this many pages of orders. */
const MAX_PAGES_PER_DAY = 50;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A short-lived token for the credentials. A wrong client ID or secret is a 401 with a plain message. */
export async function toastToken(creds: Omit<ToastCredentials, 'restaurantGuid'>, f: Fetch = fetch): Promise<string> {
  let res: Response;
  try {
    res = await f(`${creds.apiHost}/authentication/v1/authentication/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: creds.clientId, clientSecret: creds.clientSecret, userAccessType: 'TOAST_MACHINE_CLIENT' }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ToastError("Couldn't reach Toast. Check the API access URL, or try again in a minute.", 502);
  }
  if (res.status === 401 || res.status === 403) throw new ToastError("Toast didn't accept that client ID and secret. Copy them again from Toast Web.", 401);
  if (!res.ok) throw new ToastError(`Toast sign-in failed (${res.status}). Try again in a minute.`, 502);
  const body = (await res.json().catch(() => ({}))) as { token?: { accessToken?: unknown } };
  const token = body.token?.accessToken;
  if (typeof token !== 'string' || !token) throw new ToastError("Toast didn't send a sign-in token. Try again in a minute.", 502);
  return token;
}

async function toastGet(url: string, token: string, guid: string, f: Fetch): Promise<Response> {
  let res: Response;
  try {
    res = await f(url, { headers: { Authorization: `Bearer ${token}`, 'Toast-Restaurant-External-ID': guid }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ToastError("Couldn't reach Toast. Try again in a minute.", 502);
  }
  if (res.status === 401 || res.status === 403)
    throw new ToastError(
      "Toast won't share this location's orders with these credentials. In Toast Web, check the credentials include this location and the orders scope.",
      403,
    );
  if (res.status === 429) throw new ToastError('Toast says too many requests. Wait a minute and try again.', 429);
  if (!res.ok) throw new ToastError(`Toast answered ${res.status}. Try again in a minute.`, 502);
  return res;
}

/** One business day of orders (yyyymmdd), every page. */
async function ordersForDay(creds: ToastCredentials, token: string, day: string, f: Fetch): Promise<ToastOrder[]> {
  const all: ToastOrder[] = [];
  for (let page = 1; page <= MAX_PAGES_PER_DAY; page++) {
    const url = `${creds.apiHost}/orders/v2/ordersBulk?businessDate=${day}&pageSize=${PAGE_SIZE}&page=${page}`;
    const res = await toastGet(url, token, creds.restaurantGuid, f);
    const batch = (await res.json().catch(() => [])) as unknown;
    if (!Array.isArray(batch)) throw new ToastError("Toast sent orders Shakewise couldn't read. Try again in a minute.", 502);
    all.push(...(batch as ToastOrder[]));
    if (batch.length < PAGE_SIZE) break;
    await sleep(ORDERS_GAP_MS);
  }
  return all;
}

/**
 * Checks pasted credentials work for the location: signs in and reads one page of today's orders.
 * Returns the location's name when Toast shares it (needs the restaurants scope; optional).
 */
export async function checkToastConnection(creds: ToastCredentials, f: Fetch = fetch): Promise<{ name: string }> {
  const token = await toastToken(creds, f);
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  await toastGet(`${creds.apiHost}/orders/v2/ordersBulk?businessDate=${today}&pageSize=1&page=1`, token, creds.restaurantGuid, f);
  let name = '';
  try {
    const res = await f(`${creds.apiHost}/restaurants/v1/restaurants/${creds.restaurantGuid}`, {
      headers: { Authorization: `Bearer ${token}`, 'Toast-Restaurant-External-ID': creds.restaurantGuid },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { general?: { name?: unknown; locationName?: unknown } };
      const n = [body.general?.name, body.general?.locationName].filter((v): v is string => typeof v === 'string' && v.trim() !== '').join(' · ');
      name = n.slice(0, 200);
    }
  } catch {
    // The name is a nicety; the connection works without it.
  }
  return { name };
}

/** Items sold over business days `from`..`to` (yyyy-mm-dd), as a report for the sales reader. */
export async function pullToastSales(
  creds: ToastCredentials,
  from: string,
  to: string,
  f: Fetch = fetch,
): Promise<{ text: string; items: { name: string; sold: number }[]; orders: number; days: number }> {
  const days = businessDays(from, to);
  if (days.length === 0) throw new ToastError('Pick a start and end date, up to two months apart.', 400);
  const token = await toastToken(creds, f);
  const orders: ToastOrder[] = [];
  for (const [i, day] of days.entries()) {
    if (i > 0) await sleep(ORDERS_GAP_MS);
    orders.push(...(await ordersForDay(creds, token, day, f)));
  }
  const { items, orders: counted } = tallyOrders(orders);
  return { text: salesReportText(items, from, to), items, orders: counted, days: days.length };
}

/** A venue's saved credentials (secret included). Server only. */
export async function venueToastCredentials(db: SupabaseClient, venueId: string): Promise<ToastCredentials | null> {
  const { data, error } = await db.rpc('toast_credentials', { p_venue: venueId });
  if (error) throw new Error(error.message);
  const row = (data as { api_host: string; client_id: string; restaurant_guid: string; client_secret: string }[] | null)?.[0];
  if (!row) return null;
  return { apiHost: row.api_host, clientId: row.client_id, restaurantGuid: row.restaurant_guid, clientSecret: row.client_secret };
}
