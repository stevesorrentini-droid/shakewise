import { test, expect, type Page, type Route } from '@playwright/test';
import { mockUserUpdate, mockVenues, openApp, ref, searwiseUrl, signInAs, TEST_VENUE, waitForApp } from './helpers';

/**
 * The Pass: after signing in, every venue with a glance at what was last worked on, and a venue
 * opens where it was left. Each venue's bottles, cocktails and counts are its own.
 */

const BAR = { ...TEST_VENUE, id: '10000000-0000-4000-8000-000000000001', name: 'Main Bar', last_view: 'cocktails', last_active_at: new Date().toISOString() };
const ROOF = { ...TEST_VENUE, id: '20000000-0000-4000-8000-000000000002', name: 'Rooftop', last_view: 'inventory', last_active_at: '2026-11-20T18:00:00Z' };

const bourbon = (venue: string, id: string) => ({
  id,
  venue_id: venue,
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  size_ml: 750,
  cost: 28,
  units_per_case: null,
  menu_price: 10,
  pour_oz: null,
  par: null,
});
const line = (itemId: string, full: number, partial: number, received = 0) => ({
  itemId,
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  format: 'bottle',
  sizeMl: 750,
  unitsPerCase: null,
  cost: 28,
  full,
  partial,
  received,
});

/** Opens the site signed in, on The Pass. */
async function openPass(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
}

/** Two venues: Main Bar was last on Cocktails; Rooftop on Inventory with two counts and sales. */
async function twoVenues(page: Page, opts: { pro?: string[]; role?: 'manager' | 'bartender' | null } = {}) {
  await signInAs(page, 'owner@testbar.com', { role: opts.role });
  // Arriving fresh: nothing picked in this tab yet. Only on the first load, so a reload keeps the pick.
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('test:arrived')) return;
    window.sessionStorage.setItem('test:arrived', '1');
    window.sessionStorage.removeItem('shakewise:venue-picked');
  });
  const venues = [{ ...BAR }, { ...ROOF }];
  await mockVenues(page, venues);
  const items = [bourbon(BAR.id, 'bt-bar'), bourbon(ROOF.id, 'bt-roof')];
  const cocktails = [
    {
      id: 'of-bar',
      venue_id: BAR.id,
      name: 'House Old Fashioned',
      ingredients: [{ id: 'r1', name: 'Buffalo Trace', quantity: '2', unit: 'oz', price: '28', size: '750', buyUnit: 'ml', priceItemId: 'bt-bar' }],
      sell_price: 14,
      target_pct: 20,
      updated_at: '2026-12-05T10:00:00Z',
    },
  ];
  const counts = [
    {
      id: 'c2',
      venue_id: ROOF.id,
      counted_at: '2026-12-05T12:00:00Z',
      note: '',
      lines: [line('bt-roof', 2, 0.3, 1)],
      sales: [{ key: 'item:bt-roof', name: 'Buffalo Trace', sold: 42 }],
    },
    { id: 'c1', venue_id: ROOF.id, counted_at: '2026-11-28T12:00:00Z', note: '', lines: [line('bt-roof', 4, 0.5)], sales: [] },
  ];
  const seen: { table: string; url: string; method: string; body?: unknown }[] = [];
  // Each table answers with the rows the request asks for: one venue's, or (The Pass) all of yours.
  const table = (name: string, rows: Record<string, unknown>[]) =>
    page.route(`https://${ref}.supabase.co/rest/v1/${name}**`, async (route: Route) => {
      const req = route.request();
      seen.push({ table: name, url: req.url(), method: req.method(), body: req.method() === 'GET' ? undefined : req.postDataJSON() });
      if (req.method() !== 'GET') {
        const body = req.postDataJSON();
        const added = Array.isArray(body) ? body : { id: `new-${seen.length}`, ...body };
        return route.fulfill({ status: 201, json: added });
      }
      const venue = new URL(req.url()).searchParams.get('venue_id')?.replace(/^eq\./, '');
      return route.fulfill({ json: venue ? rows.filter((r) => r.venue_id === venue) : rows });
    });
  await table('price_items', items);
  await table('cocktails', cocktails);
  await table('inventory_counts', counts);
  await table('deliveries', []);
  await page.route(`https://${ref}.supabase.co/rest/v1/subscriptions**`, (r) =>
    r.fulfill({ json: (opts.pro ?? []).map((venue_id) => ({ venue_id, status: 'active', user_id: '00000000-0000-0000-0000-000000000001' })) }),
  );
  return { seen, venues };
}

const card = (page: Page, name: string) => page.getByTestId('venue-card').filter({ has: page.getByTestId('venue-card-name').filter({ hasText: name }) });

test.describe('The Pass', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('arriving signed in shows every venue, each with a glance at what was last worked on', async ({ page }) => {
    await twoVenues(page);
    await openPass(page);
    await expect(page.getByTestId('the-pass')).toContainText('Where are we working?');
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Main Bar', 'Rooftop']);

    // Main Bar was on Cocktails: its newest cocktail. 2 oz of a $28 750 ml = $2.21 on a $14 drink.
    await expect(card(page, 'Main Bar').getByTestId('venue-card-last')).toHaveText('Last on Cocktails, today');
    await expect(card(page, 'Main Bar').getByTestId('glance-cocktail')).toContainText('Last cocktail · House Old Fashioned');
    await expect(card(page, 'Main Bar').getByTestId('glance-value')).toHaveText('15.8%');
    await expect(card(page, 'Main Bar').getByTestId('glance-sub')).toHaveText('$2.21 a drink · target 20%');

    // Rooftop was on Inventory: beverage cost. 3.2 bottles × $28 = $89.60 used; 42 pours × $10 = $420.
    await expect(card(page, 'Rooftop').getByTestId('venue-card-last')).toHaveText('Last on Inventory, Nov 20');
    await expect(card(page, 'Rooftop').getByTestId('glance-cost')).toContainText('Beverage cost');
    await expect(card(page, 'Rooftop').getByTestId('glance-value')).toHaveText('21.3%');
    await expect(card(page, 'Rooftop').getByTestId('glance-sub')).toHaveText('$89.60 used · $420.00 sales · Nov 28 – Dec 5');
  });

  test('two counts with nothing used between them say to count again, never "$0.00 used"', async ({ page }) => {
    await twoVenues(page);
    // Both counts on one day, the same bottles on the shelf.
    const shelf = { itemId: 'bt-roof', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', sizeMl: 750, unitsPerCase: null, cost: 28, full: 4, partial: 0.5, received: 0 };
    await page.route(`https://${ref}.supabase.co/rest/v1/inventory_counts**`, (r) =>
      r.fulfill({
        json: [
          { id: 'c2', venue_id: ROOF.id, counted_at: '2026-12-02T18:00:00Z', note: '', lines: [shelf], sales: [] },
          { id: 'c1', venue_id: ROOF.id, counted_at: '2026-12-02T15:00:00Z', note: '', lines: [shelf], sales: [] },
        ],
      }),
    );
    await openPass(page);
    await expect(card(page, 'Rooftop').getByTestId('glance-cost')).toContainText('On the shelf');
    await expect(card(page, 'Rooftop').getByTestId('glance-value')).toHaveText('$126.00');
    await expect(card(page, 'Rooftop').getByTestId('glance-sub')).toHaveText('Nothing used between your last two counts (Dec 2). Count again in a few days to see your cost.');
  });

  test('picking a venue opens it where it was left, with only its own data', async ({ page }) => {
    const { seen } = await twoVenues(page);
    await openPass(page);
    await card(page, 'Rooftop').getByTestId('venue-card-open').click();
    await expect(page.getByTestId('venue-name')).toHaveText('Rooftop');
    // It was on Inventory, so it opens there.
    await expect(page.getByTestId('view-inventory')).toHaveAttribute('aria-pressed', 'true');
    // Every list it loaded was Rooftop's alone.
    const loads = seen.filter((s) => s.method === 'GET' && ['price_items', 'inventory_counts'].includes(s.table) && s.url.includes('venue_id'));
    expect(loads.length).toBeGreaterThan(0);
    expect(loads.every((s) => s.url.includes(`venue_id=eq.${ROOF.id}`))).toBe(true);
  });

  test('what you add goes into the venue you are in', async ({ page }) => {
    const { seen } = await twoVenues(page);
    await openPass(page);
    await card(page, 'Main Bar').getByTestId('venue-card-open').click();
    await expect(page.getByTestId('venue-name')).toHaveText('Main Bar');
    await page.getByTestId('tab-cocktails').click();
    await page.getByTestId('new-cocktail').click();
    await page.getByTestId('cocktail-name').fill('Rooftop Spritz');
    await expect.poll(() => seen.filter((s) => s.table === 'cocktails' && s.method === 'POST').length).toBeGreaterThan(0);
    const sent = seen.filter((s) => s.table === 'cocktails' && s.method === 'POST').at(-1)?.body as { venue_id: string }[];
    expect(sent.every((r) => r.venue_id === BAR.id)).toBe(true);
  });

  test('moving tabs is remembered for the glance; opening a venue is not', async ({ page }) => {
    const { venues } = await twoVenues(page);
    await openPass(page);
    await card(page, 'Main Bar').getByTestId('venue-card-open').click();
    await expect(page.getByTestId('tab-cocktails')).toHaveAttribute('aria-selected', 'true');
    // Opening on Cocktails sends nothing; moving to Batches does.
    await page.waitForTimeout(300);
    expect(venues.find((v) => v.id === BAR.id)?.last_view).toBe('cocktails');
    await page.getByTestId('tab-batches').click();
    await expect.poll(() => venues.find((v) => v.id === BAR.id)?.last_view).toBe('batches');
  });

  test('The Pass is one tap away, and a venue picked in this tab stays picked after a reload', async ({ page }) => {
    await twoVenues(page);
    await openPass(page);
    await card(page, 'Main Bar').getByTestId('venue-card-open').click();
    await page.reload();
    await waitForApp(page);
    await expect(page.getByTestId('venue-name')).toHaveText('Main Bar');
    await expect(page.getByTestId('the-pass')).toHaveCount(0);

    await page.getByTestId('open-the-pass').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    await card(page, 'Rooftop').getByTestId('venue-card-open').click();
    await expect(page.getByTestId('venue-name')).toHaveText('Rooftop');
  });

  test('add a venue: it starts empty and says so', async ({ page }) => {
    await twoVenues(page);
    await openPass(page);
    await page.getByTestId('venue-add-open').click();
    await page.getByTestId('venue-add-name').fill('  The   Patio ');
    await page.getByTestId('venue-add-save').click();
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Main Bar', 'Rooftop', 'The Patio']);
    await expect(card(page, 'The Patio').getByTestId('venue-card-last')).toHaveText('Not opened yet');
    await expect(card(page, 'The Patio').getByTestId('glance-empty')).toContainText('Nothing here yet');
  });

  test('rename a venue; delete one only after confirming, and never one still on Pro', async ({ page }) => {
    await twoVenues(page, { pro: [ROOF.id] });
    await openPass(page);
    await card(page, 'Main Bar').getByTestId('venue-card-edit').click();
    await page.getByTestId('venue-edit-name').fill('Main Bar & Kitchen');
    await page.getByTestId('venue-edit-save').click();
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Main Bar & Kitchen', 'Rooftop']);

    // Rooftop is on Pro: deleting it would leave its plan charging, so it's blocked.
    await card(page, 'Rooftop').getByTestId('venue-card-edit').click();
    await expect(page.getByTestId('venue-delete-blocked')).toContainText('Cancel its plan in Manage billing');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await card(page, 'Main Bar & Kitchen').getByTestId('venue-card-edit').click();
    await page.getByTestId('venue-delete').click();
    await expect(page.getByTestId('venue-edit')).toContainText("This can't be undone.");
    await page.getByTestId('venue-delete-confirm').click();
    await expect(page.getByTestId('venue-card-name')).toHaveText(['Rooftop']);
  });

  test('signed in from a task (Inventory), it goes straight back to it instead of The Pass', async ({ page }) => {
    await twoVenues(page);
    await page.addInitScript(() => window.localStorage.setItem('shakewise:return-to', JSON.stringify({ view: 'inventory', at: Date.now() })));
    await page.goto('/');
    await expect(page.getByTestId('venue-bar')).toBeVisible();
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('venue-bar')).toBeVisible();
  });

  test('a first sign-in asks how they use it; a manager carries on to The Pass', async ({ page }) => {
    await twoVenues(page, { role: null });
    const sent = await mockUserUpdate(page);
    await page.goto('/');
    await expect(page.getByTestId('role-chooser')).toContainText('How do you use Shakewise?');
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await page.getByTestId('role-manager').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    expect(sent).toEqual([{ role: 'manager' }]);
    await expect(page.getByTestId('role-current')).toHaveText('Manager view');
  });

  test('a bartender goes straight to the calculator: no Pass, no venue bar, and it stays that way', async ({ page }) => {
    await twoVenues(page, { role: null });
    const sent = await mockUserUpdate(page);
    await page.goto('/');
    await page.getByTestId('role-bartender').click();
    await waitForApp(page);
    expect(sent).toEqual([{ role: 'bartender' }]);
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('venue-bar')).toHaveCount(0);
    await expect(page.getByTestId('role-current')).toHaveText('Bartender view');

    // It's on the account now (the saved session carries it), so every device skips the question.
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? '{}'), `sb-${ref}-auth-token`);
    expect(stored.user.user_metadata.role).toBe('bartender');
  });

  test('a bartender arriving signed in goes straight in, never asked again', async ({ page }) => {
    await twoVenues(page, { role: 'bartender' });
    await page.goto('/');
    await waitForApp(page);
    await expect(page.getByTestId('role-chooser')).toHaveCount(0);
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('venue-bar')).toHaveCount(0);
  });

  test('a bartender who starts running a bar switches to manager view, and The Pass opens', async ({ page }) => {
    await twoVenues(page, { role: 'bartender' });
    const sent = await mockUserUpdate(page, 'owner@testbar.com', { role: 'bartender' });
    await page.goto('/');
    await waitForApp(page);
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await page.getByTestId('role-switch-button').click();
    await expect(page.getByTestId('the-pass')).toBeVisible();
    expect(sent).toEqual([{ role: 'manager' }]);

    // ...and back: straight to the calculator.
    await page.getByTestId('role-switch-button').click();
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('venue-bar')).toHaveCount(0);
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });

  test('if the choice can\'t be saved, it says so and stays on the question', async ({ page }) => {
    await twoVenues(page, { role: null });
    await page.route(`https://${ref}.supabase.co/auth/v1/user**`, (r) => r.fulfill({ status: 500, json: { msg: 'down' } }));
    await page.goto('/');
    await page.getByTestId('role-bartender').click();
    await expect(page.getByTestId('role-error')).toHaveText('Could not save that. Check your connection and try again.');
    await expect(page.getByTestId('role-chooser')).toBeVisible();
  });

  test('guests never see The Pass', async ({ page }) => {
    await openApp(page);
    await expect(page.getByTestId('the-pass')).toHaveCount(0);
    await expect(page.getByTestId('venue-bar')).toHaveCount(0);
    await expect(page.getByTestId('role-switch')).toHaveCount(0);
    await expect(page.getByTestId('tab-spirits')).toBeVisible();
  });
});

/**
 * The kitchen: each venue's Searwise data (same account, same venues), when the switch to Searwise
 * is on. A card gets a kitchen line and a "Kitchen ↗" door only if that venue has a kitchen.
 */
test.describe('The Pass: the kitchen in Searwise', () => {
  const SEARWISE = searwiseUrl();
  test.skip(!ref || !SEARWISE, 'Set NEXT_PUBLIC_SEARWISE_URL to turn the kitchen on');

  /** Rooftop has a kitchen: 2 ingredients, 3 dishes and a sauce, and two food counts. Main Bar has none. */
  async function kitchen(page: Page, opts: { fail?: boolean } = {}) {
    const rows: Record<string, Record<string, unknown>[]> = {
      food_ingredients: [{ venue_id: ROOF.id }, { venue_id: ROOF.id }],
      food_dishes: [
        { venue_id: ROOF.id, kind: 'dish' },
        { venue_id: ROOF.id, kind: 'dish' },
        { venue_id: ROOF.id, kind: 'dish' },
        { venue_id: ROOF.id, kind: 'sub' },
      ],
      food_counts: [
        // 1 case + 8 lb of 40 lb chicken at $129.60 ($155.52) + 5 lb of a 25 lb rice bag at $24.50 ($4.90).
        {
          venue_id: ROOF.id,
          counted_at: '2026-11-30T22:00:00Z',
          lines: [
            { full: 1, loose: 8, packSize: 40, price: 129.6 },
            { full: 0, loose: 5, packSize: 25, price: 24.5 },
          ],
        },
        { venue_id: ROOF.id, counted_at: '2026-11-23T22:00:00Z', lines: [{ full: 9, loose: 0, packSize: 40, price: 129.6 }] },
      ],
    };
    for (const [name, data] of Object.entries(rows)) {
      await page.route(`https://${ref}.supabase.co/rest/v1/${name}**`, (r) =>
        opts.fail ? r.fulfill({ status: 500, json: { message: 'boom' } }) : r.fulfill({ json: data }),
      );
    }
  }

  test('a venue with a kitchen shows it at a glance, with a door to it; one quiet invite for the rest', async ({ page }) => {
    await twoVenues(page);
    await kitchen(page);
    await openPass(page);

    await expect(card(page, 'Rooftop').getByTestId('kitchen-summary')).toHaveText('3 dishes · 1 sub-recipe');
    await expect(card(page, 'Rooftop').getByTestId('kitchen-count')).toHaveText(' · counted Nov 30, $160.42 on hand');
    await expect(card(page, 'Main Bar').getByTestId('venue-card-kitchen')).toHaveCount(0);
    // The bar glance is unchanged.
    await expect(card(page, 'Rooftop').getByTestId('glance-value')).toHaveText('21.3%');
    await expect(page.getByTestId('pass-kitchen-invite')).toHaveCount(1);
  });

  test("the kitchen door opens Searwise signed in, on that venue, without opening the bar", async ({ page }) => {
    await twoVenues(page);
    await kitchen(page);
    const asked: unknown[] = [];
    await page.route('**/api/switch', (r) => {
      asked.push(r.request().postDataJSON());
      return r.fulfill({ json: { url: `${SEARWISE}/#handoff=${'ab'.repeat(28)}&venue=${ROOF.id}` } });
    });
    await page.route(`${SEARWISE}/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Searwise</h1>' }));
    await openPass(page);

    await card(page, 'Rooftop').getByTestId('venue-card-kitchen-open').click();
    await page.waitForURL((u) => u.href.startsWith(SEARWISE!));
    expect(asked).toEqual([{ venueId: ROOF.id }]);
    expect(page.url()).toContain(`venue=${ROOF.id}`);
  });

  test("if the kitchen can't be loaded, The Pass carries on without it", async ({ page }) => {
    await twoVenues(page);
    await kitchen(page, { fail: true });
    await openPass(page);
    await expect(card(page, 'Rooftop').getByTestId('glance-value')).toHaveText('21.3%');
    await expect(page.getByTestId('venue-card-kitchen')).toHaveCount(0);
    await expect(page.getByTestId('the-pass-error')).toHaveCount(0);
  });
});
