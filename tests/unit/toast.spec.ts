import { test, expect } from '@playwright/test';
import { businessDays, cleanToastHost, isGuid, MAX_PULL_DAYS, salesReportText, tallyOrders, type ToastOrder } from '../../src/lib/toast';
import { checkToastConnection, pullToastSales, ToastError } from '../../src/lib/server/toast';

const GUID = '4622e7a9-b4be-3fef-9220-b3dad273e0b4';
const creds = { apiHost: 'https://ws-api.toasttab.com', clientId: 'client', clientSecret: 'secret', restaurantGuid: GUID };

test.describe('What a manager pastes from Toast Web', () => {
  test("only Toast's own HTTPS hosts are accepted for the API access URL", () => {
    expect(cleanToastHost('https://ws-api.toasttab.com')).toBe('https://ws-api.toasttab.com');
    expect(cleanToastHost(' https://WS-API.toasttab.com/ ')).toBe('https://ws-api.toasttab.com');
    expect(cleanToastHost('https://ws-sandbox-api.eng.toasttab.com/authentication')).toBe('https://ws-sandbox-api.eng.toasttab.com');
    for (const bad of ['http://ws-api.toasttab.com', 'https://toasttab.com.evil.io', 'https://evil.io/?x=toasttab.com', 'https://user:pw@ws-api.toasttab.com', 'https://ws-api.toasttab.com:8443', 'ws-api.toasttab.com', ''])
      expect(cleanToastHost(bad)).toBeNull();
  });

  test('a location GUID is a GUID', () => {
    expect(isGuid(GUID)).toBe(true);
    expect(isGuid(GUID.toUpperCase())).toBe(true);
    expect(isGuid('not-a-guid')).toBe(false);
  });
});

test.describe('The business days a pull covers', () => {
  test('both ends included, as yyyymmdd', () => {
    expect(businessDays('2026-12-30', '2027-01-02')).toEqual(['20261230', '20261231', '20270101', '20270102']);
    expect(businessDays('2026-12-01', '2026-12-01')).toEqual(['20261201']);
  });
  test('backwards, malformed or longer than two months: nothing', () => {
    expect(businessDays('2026-12-02', '2026-12-01')).toEqual([]);
    expect(businessDays('12/01/2026', '2026-12-02')).toEqual([]);
    expect(businessDays('2026-01-01', '2026-12-31')).toEqual([]);
    expect(MAX_PULL_DAYS).toBe(62);
  });
});

const sel = (displayName: string, quantity = 1, extra: Record<string, unknown> = {}) => ({ displayName, quantity, ...extra });

test.describe('Totalling items sold', () => {
  test('counts every selection on live checks; voided orders, checks and items are skipped', () => {
    const orders: ToastOrder[] = [
      { checks: [{ selections: [sel('Margarita', 2), sel('Tito’s Soda')] }] },
      { checks: [{ selections: [sel('Margarita'), sel('Margarita', 1, { voided: true })] }, { voided: true, selections: [sel('Margarita', 5)] }] },
      { voided: true, checks: [{ selections: [sel('Margarita', 9)] }] },
      { deleted: true, checks: [{ selections: [sel('Margarita', 9)] }] },
      { checks: [{ deleted: true, selections: [sel('Margarita', 9)] }] },
    ];
    const { items, orders: n } = tallyOrders(orders);
    expect(items).toEqual([
      { name: 'Margarita', sold: 3 },
      { name: 'Tito’s Soda', sold: 1 },
    ]);
    expect(n).toBe(2);
  });

  test('modifiers are listed apart, times the item they were on', () => {
    const { items } = tallyOrders([
      { checks: [{ selections: [sel('Vodka Soda', 2, { modifiers: [sel("Tito's"), sel('Lime', 1, { voided: true })] }), sel('Vodka Soda', 1, { modifiers: [sel("Tito's")] })] }] },
    ]);
    // A tie lists alphabetically.
    expect(items).toEqual([
      { name: "Tito's (modifier)", sold: 3 },
      { name: 'Vodka Soda', sold: 3 },
    ]);
  });

  test('the report text is a plain product mix, quoted where needed', () => {
    const text = salesReportText([{ name: 'Gin, house', sold: 4 }, { name: 'Old Fashioned', sold: 2 }], '2026-12-01', '2026-12-14');
    expect(text).toBe('Toast item sales, business dates 2026-12-01 to 2026-12-14\nItem,Quantity sold\n"Gin, house",4\nOld Fashioned,2');
  });
});

/** A pretend Toast: sign-in, orders by business date (pages of `perPage`), restaurant info. */
function fakeToast(opts: { ordersByDay?: Record<string, ToastOrder[]>; login?: number; orders?: number; name?: string } = {}) {
  const calls: string[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if (url.pathname === '/authentication/v1/authentication/login') {
      const body = JSON.parse(String(init?.body));
      expect(body).toEqual({ clientId: 'client', clientSecret: 'secret', userAccessType: 'TOAST_MACHINE_CLIENT' });
      if (opts.login) return new Response('{}', { status: opts.login });
      return Response.json({ token: { accessToken: 'tok' } });
    }
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.get('toast-restaurant-external-id')).toBe(GUID);
    if (url.pathname === '/orders/v2/ordersBulk') {
      if (opts.orders) return new Response('{}', { status: opts.orders });
      const day = url.searchParams.get('businessDate')!;
      const page = Number(url.searchParams.get('page'));
      const size = Number(url.searchParams.get('pageSize'));
      const all = opts.ordersByDay?.[day] ?? [];
      return Response.json(all.slice((page - 1) * size, page * size));
    }
    if (url.pathname === `/restaurants/v1/restaurants/${GUID}`) {
      return opts.name ? Response.json({ general: { name: opts.name } }) : new Response('{}', { status: 403 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

test.describe('Talking to Toast', () => {
  test('checking a connection signs in, reads one page of orders, and picks up the location name', async () => {
    const { f, calls } = fakeToast({ name: 'Legacy Bar' });
    expect(await checkToastConnection(creds, f)).toEqual({ name: 'Legacy Bar' });
    expect(calls[0]).toBe('/authentication/v1/authentication/login');
    expect(calls[1]).toMatch(/^\/orders\/v2\/ordersBulk\?businessDate=\d{8}&pageSize=1&page=1$/);
  });

  test('without the restaurants scope, the name is simply left out', async () => {
    const { f } = fakeToast();
    expect(await checkToastConnection(creds, f)).toEqual({ name: '' });
  });

  test('a wrong client ID or secret says so', async () => {
    const { f } = fakeToast({ login: 401 });
    await expect(checkToastConnection(creds, f)).rejects.toThrow("Toast didn't accept that client ID and secret");
  });

  test("credentials without this location or the orders scope say what to check in Toast Web", async () => {
    const { f } = fakeToast({ orders: 403 });
    const err = await checkToastConnection(creds, f).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToastError);
    expect((err as ToastError).status).toBe(403);
    expect((err as Error).message).toContain('include this location and the orders scope');
  });

  test('a pull reads every business day and every page, and totals the items', async () => {
    const many = Array.from({ length: 130 }, () => ({ checks: [{ selections: [sel('Margarita')] }] }));
    const { f, calls } = fakeToast({ ordersByDay: { '20261201': many, '20261202': [{ checks: [{ selections: [sel('Old Fashioned', 2)] }] }] } });
    const out = await pullToastSales(creds, '2026-12-01', '2026-12-02', f);
    expect(out.items).toEqual([
      { name: 'Margarita', sold: 130 },
      { name: 'Old Fashioned', sold: 2 },
    ]);
    expect(out.orders).toBe(131);
    expect(out.days).toBe(2);
    expect(out.text).toContain('Margarita,130');
    // Day one took two pages of 100; day two one.
    expect(calls.filter((c) => c.startsWith('/orders/'))).toEqual([
      '/orders/v2/ordersBulk?businessDate=20261201&pageSize=100&page=1',
      '/orders/v2/ordersBulk?businessDate=20261201&pageSize=100&page=2',
      '/orders/v2/ordersBulk?businessDate=20261202&pageSize=100&page=1',
    ]);
  });

  test('a pull with bad dates asks for dates before calling Toast', async () => {
    const { f, calls } = fakeToast();
    await expect(pullToastSales(creds, '2026-12-05', '2026-12-01', f)).rejects.toThrow('Pick a start and end date');
    expect(calls).toEqual([]);
  });
});

import { businessDaysBetween } from '../../src/lib/sales-periods';

test.describe("A count's business days, for a Toast pull", () => {
  const at = (d: number, h: number) => new Date(2026, 11, d, h, 0, 0).toISOString();
  test('morning counts (before service): from the first count day to the day before the second', () => {
    expect(businessDaysBetween(at(1, 10), at(15, 10))).toEqual({ from: '2026-12-01', to: '2026-12-14' });
  });
  test('night counts (after close): from the day after the first to the second count day', () => {
    expect(businessDaysBetween(at(1, 23), at(15, 23))).toEqual({ from: '2026-12-02', to: '2026-12-15' });
  });
  test('counts a day apart never give an empty range', () => {
    expect(businessDaysBetween(at(1, 23), at(2, 9))).toEqual({ from: '2026-12-02', to: '2026-12-02' });
  });
});
