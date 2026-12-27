import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, TEST_VENUE } from './helpers';

// Shift handoff: the last shift's note first, until Got it; and writing one for the next shift.

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function open(page: Page, rows: Record<string, unknown>[]) {
  const posted: Record<string, unknown>[] = [];
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, []);
  await mockInventory(page, []);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
  await page.route(`https://${ref}.supabase.co/rest/v1/shift_handoffs**`, async (route) => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({ json: rows });
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posted.push(body);
      return route.fulfill({ status: 201, json: { id: 'new', created_at: new Date().toISOString(), ...body } });
    }
    return route.fulfill({ status: 204 });
  });
  await openApp(page);
  return posted;
}

test.describe('Shift handoff', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test("the last shift's handoff shows first, and Got it puts it away for good", async ({ page }) => {
    await open(page, [
      { id: 'h1', venue_id: TEST_VENUE.id, eighty_six: 'Aperol, Topo Chico', running_low: 'Limes', left_to_do: 'Batch Negronis', note: 'Ice machine slow.', initials: 'JR', created_at: ago(600), user_id: 'someone-else' },
    ]);
    const card = page.getByTestId('handoff');
    await expect(card.getByRole('heading')).toHaveText('From last shift');
    await expect(card.getByTestId('handoff-86').locator('li')).toHaveText(['Aperol', 'Topo Chico']);
    await expect(card.getByTestId('handoff-low').locator('li')).toHaveText(['Limes']);
    await expect(card.getByTestId('handoff-note')).toHaveText('Ice machine slow.');
    await card.getByTestId('handoff-got-it').click();
    await expect(card.getByTestId('handoff-status')).toContainText('by JR');
    await openApp(page);
    await expect(page.getByTestId('handoff-status')).toContainText('Last handoff');
  });

  test('write a handoff for the next shift', async ({ page }) => {
    const posted = await open(page, []);
    const card = page.getByTestId('handoff');
    await card.getByTestId('handoff-write').click();
    await card.getByTestId('handoff-save').click();
    await expect(card.getByTestId('handoff-error')).toContainText("Add what was 86'd");
    await card.getByTestId('handoff-eightySix').fill('Aperol');
    await card.getByTestId('handoff-leftToDo').fill('Batch Negronis for Friday');
    await card.getByTestId('handoff-initials').fill('SS');
    await card.getByTestId('handoff-save').click();
    await expect(card.getByTestId('handoff-status')).toHaveText('Saved. The next shift sees it first.');
    expect(posted[0]).toMatchObject({ venue_id: TEST_VENUE.id, app: 'shakewise', eighty_six: 'Aperol', left_to_do: 'Batch Negronis for Friday', initials: 'SS' });
  });
});
