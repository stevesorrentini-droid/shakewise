import { test, expect, type Page } from '@playwright/test';
import { codeDay } from '../src/lib/pro-codes';
import { daysFromNow, mockEmptyTables, openApp, ref, signInAs } from './helpers';

/**
 * Pro codes: 30 days of Pro with no card, for invited testers. Typed in under the plan badge, or
 * from an invite link (?code=…) that's used by itself right after sign-in. Tested with the
 * /api/pro-code route and the pro_codes table mocked.
 */

const UNTIL = daysFromNow(30);

/** Fakes /api/pro-code and the pro_codes table: a code works once; after that the table shows it. */
async function mockCodes(page: Page, valid: string, sent: { code: string; auth: string | null }[] = []) {
  const state = { used: false };
  await page.route(`https://${ref}.supabase.co/rest/v1/pro_codes**`, (r) => r.fulfill({ json: state.used ? [{ pro_until: UNTIL }] : [] }));
  await page.route('**/api/pro-code', async (r) => {
    const { code } = r.request().postDataJSON() as { code: string };
    sent.push({ code, auth: r.request().headers()['authorization'] ?? null });
    if (code !== valid) return r.fulfill({ status: 404, json: { error: "That code isn't valid. Check it and try again." } });
    state.used = true;
    return r.fulfill({ json: { code, proUntil: UNTIL } });
  });
  return sent;
}

test.describe('Pro codes', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('during the beta, the badge says when it ends, and a typed code adds 30 days after that', async ({ page }) => {
    await signInAs(page, 'mike@bar.com');
    await mockEmptyTables(page);
    const sent = await mockCodes(page, 'SW-MIKE-4F7Q');
    await openApp(page);
    await expect(page.getByTestId('plan-badge')).toHaveText('Pro · free during the beta, until Dec 14');

    await page.getByTestId('pro-code-open').click();
    await page.getByTestId('pro-code-input').fill('wrong-code');
    await page.getByTestId('pro-code-apply').click();
    await expect(page.getByTestId('pro-code-result')).toHaveText("That code isn't valid. Check it and try again.");

    await page.getByTestId('pro-code-input').fill(' sw-mike-4f7q ');
    await page.getByTestId('pro-code-apply').click();
    await expect(page.getByTestId('pro-code-active')).toHaveText(`Your code gives you Pro free until ${codeDay(UNTIL)}.`);
    await expect(page.getByTestId('pro-code-form')).toHaveCount(0);
    // Sent tidied up, as the signed-in account.
    expect(sent.map((s) => s.code)).toEqual(['WRONG-CODE', 'SW-MIKE-4F7Q']);
    expect(sent[1].auth).toMatch(/^Bearer /);
  });

  test('an invite link keeps the code through sign-in, then adds it by itself', async ({ page }) => {
    await mockEmptyTables(page);
    const sent = await mockCodes(page, 'SW-MIKE-4F7Q');
    await openApp(page, '/?code=sw-mike-4f7q');
    await expect(page.getByTestId('pro-code-waiting')).toHaveText("You have a Shakewise Pro code (SW-MIKE-4F7Q). Sign in and it's added to your account.");
    // The code leaves the address bar, so it isn't shared by accident.
    await expect(page).toHaveURL(/\/$/);

    // Signing in (the emailed link brings them back signed in).
    await signInAs(page, 'mike@bar.com');
    await mockEmptyTables(page);
    await mockCodes(page, 'SW-MIKE-4F7Q', sent);
    await openApp(page);
    await expect(page.getByTestId('pro-code-active')).toHaveText(`Your code gives you Pro free until ${codeDay(UNTIL)}.`);
    expect(sent.map((s) => s.code)).toEqual(['SW-MIKE-4F7Q']);
    await expect(page.getByTestId('pro-code-waiting')).toHaveCount(0);

    // Used once: a reload doesn't send it again.
    await page.reload();
    await expect(page.getByTestId('pro-code-active')).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('a code someone else used says so, and is dropped', async ({ page }) => {
    await signInAs(page, 'mike@bar.com');
    await mockEmptyTables(page);
    await page.route('**/api/pro-code', (r) => r.fulfill({ status: 409, json: { error: 'That code has already been used.' } }));
    await openApp(page, '/?code=SW-USED-0000');
    await expect(page.getByTestId('pro-code-result')).toHaveText('That code has already been used.');
    expect(await page.evaluate(() => window.localStorage.getItem('shakewise:pro-code'))).toBeNull();
  });

  test('once billing is on, a code means Pro free until it ends, with nothing to manage and a plan to start any time', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('shakewise.billing-preview', '1'));
    await signInAs(page, 'mike@bar.com');
    await mockEmptyTables(page);
    await page.route(`https://${ref}.supabase.co/rest/v1/pro_codes**`, (r) => r.fulfill({ json: [{ pro_until: UNTIL }] }));
    await openApp(page);
    await expect(page.getByTestId('plan-badge')).toHaveText(`Pro · free until ${codeDay(UNTIL)}`);
    await expect(page.getByTestId('upgrade-button')).toHaveCount(0);
    await expect(page.getByTestId('manage-billing')).toHaveCount(0);
    await expect(page.getByTestId('start-pro')).toBeVisible();
    // Pro features are open.
    await page.getByTestId('view-inventory').click();
    await expect(page.getByTestId('inventory-plan')).toHaveText('Pro');
    await expect(page.getByTestId('inventory-locked')).toHaveCount(0);
  });

  test('once billing is on, without a code or a plan, "Have a code?" sits under the trial button', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('shakewise.billing-preview', '1'));
    await signInAs(page, 'mike@bar.com');
    await mockEmptyTables(page);
    await openApp(page);
    await expect(page.getByTestId('upgrade-button')).toBeVisible();
    await expect(page.getByTestId('pro-code-open')).toBeVisible();
  });
});
