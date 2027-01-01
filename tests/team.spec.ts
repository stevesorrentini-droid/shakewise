import { test, expect, type Page, type Route } from '@playwright/test';
import { mockEmptyTables, mockPriceItems, mockVenues, ref, signInAs, TEST_USER_ID, TEST_VENUE, waitForApp, type Row } from './helpers';

/**
 * Team access: an owner (or a Manager) shares an invite link; whoever opens it joins the venue as a
 * Manager or Staff. Staff see everything and count, but the screens hide what they can't change
 * (the database refuses it too: supabase/tests/team.sql).
 */

const BOSS = '00000000-0000-0000-0000-0000000000b0';
const OWN = { ...TEST_VENUE, name: 'My venue' };
const SHARED = { ...TEST_VENUE, id: '50000000-0000-4000-8000-000000000005', name: 'Main Bar', user_id: BOSS };
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

const bottle: Row & { venue_id: string } = {
  id: 'bt-main',
  venue_id: SHARED.id,
  name: 'Buffalo Trace',
  category: 'spirit',
  type: 'Bourbon',
  size_ml: 750,
  cost: 27.75,
  format: 'bottle',
  units_per_case: null,
  menu_price: 10,
  pour_oz: null,
  par: null,
};

const rpc = (name: string) => `https://${ref}.supabase.co/rest/v1/rpc/${name}**`;

/** Signed in with your own venue; `shared` adds Main Bar (owned by someone else) with your role in it. */
async function setup(page: Page, opts: { shared?: 'manager' | 'staff'; picked?: boolean } = {}) {
  await signInAs(page, 'me@testbar.com');
  await mockEmptyTables(page);
  const venues = [{ ...OWN }, ...(opts.shared ? [{ ...SHARED }] : [])];
  const members = opts.shared ? [{ venue_id: SHARED.id, role: opts.shared }] : [];
  await mockVenues(page, venues, members);
  await mockPriceItems(page, opts.shared ? [bottle] : []);
  if (opts.picked === false) await page.addInitScript(() => window.sessionStorage.removeItem('shakewise:venue-picked'));
  if (opts.shared) await page.addInitScript((id) => window.localStorage.setItem('shakewise:venue', id), SHARED.id);
  return { venues, members };
}

test.describe('Team access', () => {
  test('the owner makes a Staff link from The Pass and sees the team', async ({ page }) => {
    await setup(page, { picked: false });
    const invites: { token: string; role: string; created_at: string; expires_at: string }[] = [];
    await page.route(rpc('venue_team'), (r) =>
      r.fulfill({
        json: [
          { user_id: TEST_USER_ID, email: 'me@testbar.com', role: 'owner', joined_at: '2026-01-01T00:00:00Z' },
          { user_id: 'staff-1', email: 'sam@testbar.com', role: 'staff', joined_at: '2026-12-01T00:00:00Z' },
        ],
      }),
    );
    await page.route(`https://${ref}.supabase.co/rest/v1/venue_invites**`, async (route: Route) => {
      const req = route.request();
      if (req.method() === 'GET') return route.fulfill({ json: invites });
      if (req.method() === 'POST') {
        const body = req.postDataJSON() as { role: string; venue_id: string };
        expect(body.venue_id).toBe(OWN.id);
        const invite = { token: TOKEN, role: body.role, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() };
        invites.unshift(invite);
        return route.fulfill({ status: 201, json: invite });
      }
      return route.fulfill({ status: 204 });
    });

    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('venue-card-edit').first().click();
    const team = page.getByTestId('venue-team');
    await expect(team.getByTestId('team-member')).toHaveCount(2);
    await expect(team.getByTestId('team-member').nth(1)).toContainText('sam@testbar.com');
    // The owner picks a role for each person and for each link.
    await expect(team.getByTestId('team-member-role-select')).toHaveValue('staff');
    await expect(page.getByTestId('invite-role')).toHaveValue('staff');
    await page.getByTestId('invite-create').click();
    await expect(page.getByTestId('invite-item')).toHaveCount(1);
    await expect(page.getByTestId('invite-item')).toContainText('Staff link');
    await expect(page.getByTestId('invite-url')).toHaveValue(new RegExp(`/\\?join=${TOKEN}$`));
  });

  test('signed out, a link says which venue and role, and offers the sign-in right there', async ({ page }) => {
    await page.route(rpc('invite_preview'), (r) => r.fulfill({ json: [{ venue_name: 'Main Bar', role: 'staff', expired: false }] }));
    await page.goto(`/?join=${TOKEN}`);
    await waitForApp(page);
    await expect(page.getByTestId('join-invite')).toBeVisible();
    await expect(page.getByTestId('join-venue-name')).toHaveText('Join Main Bar as Staff');
    await expect(page.getByTestId('join-invite')).toContainText('counts inventory');
    // The link waits through the sign-in, and the address bar is tidied.
    expect(new URL(page.url()).searchParams.has('join')).toBe(false);
    expect(await page.evaluate(() => window.localStorage.getItem('shakewise:join'))).toBe(TOKEN);
    await page.getByTestId('join-not-now').click();
    await expect(page.getByTestId('join-invite')).toHaveCount(0);
  });

  test('an expired link says so, signed out or in', async ({ page }) => {
    await page.route(rpc('invite_preview'), (r) => r.fulfill({ json: [{ venue_name: 'Main Bar', role: 'staff', expired: true }] }));
    await page.goto(`/?join=${TOKEN}`);
    await expect(page.getByTestId('join-invalid')).toContainText('expired');

    // Tabs share storage: left open, the signed-out tab picks up the session below and can use up the invite first.
    const context = page.context();
    await page.close();
    const signedIn = await context.newPage();
    await setup(signedIn);
    await signedIn.route(rpc('accept_venue_invite'), (r) =>
      r.fulfill({ status: 400, json: { code: 'P0001', message: 'This invite link has expired. Ask for a new one.', details: null, hint: null } }),
    );
    await signedIn.goto(`/?join=${TOKEN}`);
    await expect(signedIn.getByTestId('join-error')).toContainText('This invite link has expired. Ask for a new one.');
  });

  test('signed in, the link joins Main Bar as Staff and opens it; Staff see everything but change nothing', async ({ page }) => {
    const { venues, members } = await setup(page);
    let accepted = 0;
    await page.route(rpc('accept_venue_invite'), (r) => {
      accepted += 1;
      expect(r.request().postDataJSON()).toEqual({ t: TOKEN });
      venues.push({ ...SHARED });
      members.push({ venue_id: SHARED.id, role: 'staff' });
      return r.fulfill({ json: [{ venue_id: SHARED.id, venue_name: 'Main Bar', role: 'staff' }] });
    });
    await page.route(`https://${ref}.supabase.co/rest/v1/cocktails**`, (r) =>
      r.request().method() === 'GET'
        ? r.fulfill({
            json: [
              {
                id: 'of-main',
                name: 'Old Fashioned',
                ingredients: [{ id: 'r1', name: 'Buffalo Trace', quantity: '2', unit: 'oz', price: '27.75', size: '750', buyUnit: 'ml', priceItemId: 'bt-main' }],
                sell_price: 15,
                target_pct: 20,
                spec: {},
                batch: null,
                batch_plans: null,
              },
            ],
          })
        : r.fulfill({ status: 403, json: { message: 'new row violates row-level security policy' } }),
    );

    await page.goto(`/?join=${TOKEN}`);
    await expect(page.getByTestId('join-done')).toContainText('You joined Main Bar as Staff.');
    await expect(page.getByTestId('venue-name')).toHaveText('Main Bar');
    expect(accepted).toBe(1);

    // No tools that change prices; a line says what Staff can do.
    await expect(page.getByTestId('staff-note')).toContainText("You're Staff at Main Bar");
    for (const id of ['add-bottle-open', 'invoice-open', 'import-open', 'sales-open']) await expect(page.getByTestId(id)).toHaveCount(0);
    // A bottle's cost shows, with nothing to save it with.
    await expect(page.getByText('Buffalo Trace').first()).toBeVisible();
    await expect(page.getByTestId('save-bottle')).toHaveCount(0);

    // Cocktails: readable, the editor locked, the spec sheet still there.
    await page.getByTestId('tab-cocktails').click();
    await expect(page.getByTestId('cocktail-name')).toHaveValue('Old Fashioned');
    await expect(page.getByTestId('cocktail-name')).toBeDisabled();
    await expect(page.getByTestId('new-cocktail')).toHaveCount(0);

    // Menu check-up: the prices show, the boxes are locked.
    await page.getByTestId('tab-menu').click();
    await expect(page.getByTestId('menu-line').first()).toBeVisible();
    await expect(page.getByTestId('menu-line').first().locator('input').first()).toBeDisabled();

    // The link was used once, and isn't kept for another sign-in.
    expect(await page.evaluate(() => window.localStorage.getItem('shakewise:join'))).toBeNull();
  });

  test("on The Pass a shared venue says it's shared and your role; Staff see the team and can leave", async ({ page }) => {
    await setup(page, { shared: 'staff', picked: false });
    await page.route(rpc('venue_team'), (r) =>
      r.fulfill({
        json: [
          { user_id: BOSS, email: 'boss@mainbar.com', role: 'owner', joined_at: '2026-01-01T00:00:00Z' },
          { user_id: TEST_USER_ID, email: 'me@testbar.com', role: 'staff', joined_at: '2026-12-01T00:00:00Z' },
        ],
      }),
    );
    let left = false;
    await page.route(`https://${ref}.supabase.co/rest/v1/venue_members**`, (r) => {
      if (r.request().method() !== 'DELETE') return r.fallback();
      left = true;
      return r.fulfill({ json: [{ user_id: TEST_USER_ID }] });
    });

    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    const cards = page.getByTestId('venue-card');
    await expect(cards).toHaveCount(2);
    // Your own venue first; the shared one after it, marked.
    await expect(cards.nth(0).getByTestId('venue-card-name')).toHaveText('My venue');
    await expect(cards.nth(1).getByTestId('venue-card-role')).toHaveText('Shared with you · Staff');
    await expect(cards.nth(0).getByTestId('venue-card-role')).toHaveCount(0);

    await cards.nth(1).getByTestId('venue-card-edit').click();
    const edit = page.getByTestId('venue-edit');
    // Staff don't rename, delete, change roles or make links.
    await expect(edit.getByTestId('venue-edit-name')).toHaveCount(0);
    await expect(edit.getByTestId('venue-delete')).toHaveCount(0);
    await expect(edit.getByTestId('invite-create')).toHaveCount(0);
    await expect(edit.getByTestId('team-member-role-select')).toHaveCount(0);
    await expect(edit.getByTestId('team-member')).toHaveCount(2);
    await expect(edit.getByTestId('team-member').nth(1)).toContainText('(you)');

    await edit.getByTestId('team-leave').click();
    await edit.getByTestId('team-leave-confirm').click();
    await expect(page.getByTestId('venue-card')).toHaveCount(1);
    expect(left).toBe(true);
  });

  test('a Manager edits as usual and invites Staff only', async ({ page }) => {
    await setup(page, { shared: 'manager', picked: false });
    await page.route(rpc('venue_team'), (r) =>
      r.fulfill({ json: [{ user_id: BOSS, email: 'boss@mainbar.com', role: 'owner', joined_at: '2026-01-01T00:00:00Z' }] }),
    );
    await page.route(`https://${ref}.supabase.co/rest/v1/venue_invites**`, (r) => r.fulfill({ json: [] }));
    await page.goto('/');
    await expect(page.getByTestId('the-pass')).toBeVisible({ timeout: 20_000 });
    const shared = page.getByTestId('venue-card').nth(1);
    await expect(shared.getByTestId('venue-card-role')).toHaveText('Shared with you · Manager');
    await shared.getByTestId('venue-card-edit').click();
    const edit = page.getByTestId('venue-edit');
    await expect(edit.getByTestId('venue-edit-name')).toBeVisible();
    // Only the owner deletes a venue; a Manager's links are Staff links.
    await expect(edit.getByTestId('venue-delete')).toHaveCount(0);
    await expect(edit.getByTestId('invite-role')).toHaveCount(0);
    await expect(edit.getByTestId('invite-create')).toBeVisible();

    // In the venue itself, a Manager has every tool.
    await edit.getByTestId('venue-edit-close').click();
    await shared.getByTestId('venue-card-open').click();
    await waitForApp(page);
    await expect(page.getByTestId('venue-name')).toHaveText('Main Bar');
    await expect(page.getByTestId('add-bottle-open')).toBeVisible();
    await expect(page.getByTestId('staff-note')).toHaveCount(0);
  });
});
