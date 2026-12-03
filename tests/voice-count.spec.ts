import { test, expect, type Page } from '@playwright/test';
import { mockInventory, mockPriceItems, openApp, ref, signInAs, type Row } from './helpers';

/** Count by voice: say the count, check what was heard, and it fills in the count sheet. */

const bar = (): Row[] => [
  { id: 'tito', name: "Tito's Handmade Vodka", category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 1000, cost: 24 },
  { id: 'camp', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31 },
  { id: 'ml', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, units_per_case: 24, cost: 28 },
];

const row = (page: Page, name: string) => page.locator(`[data-testid="count-row"][data-item="${name}"]`);

async function startCount(page: Page, reply: { status?: number; json: unknown }, sent: string[] = []) {
  await signInAs(page, 'owner@testbar.com');
  await mockPriceItems(page, bar());
  await mockInventory(page, []);
  await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions,deliveries}**`, (r) => r.fulfill({ json: [] }));
  await page.route('**/api/inventory/voice', async (route) => {
    sent.push((route.request().postDataJSON() as { transcript: string }).transcript);
    await route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  await openApp(page);
  await page.getByTestId('view-inventory').click();
  await page.getByTestId('inventory-start').click();
  await expect(page.getByTestId('voice-count')).toBeVisible();
}

const heard = {
  lines: [
    { heard: 'titos two in the well', itemId: 'tito', full: 2, partial: 0.5, note: '' },
    { heard: 'camp ari one point seven', itemId: 'camp', full: 1, partial: 0.7, note: '' },
    { heard: 'titos three in back', itemId: 'tito', full: 3, partial: 0, note: '' },
    { heard: 'miller lite two cases and six', itemId: 'ml', full: 2, partial: 6, note: '' },
    { heard: 'grey goose one', itemId: null, full: 1, partial: 0, note: 'not on the list' },
  ],
};

test.describe('Count by voice', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('what was said is checked, then fills in the count (a bottle said twice is added up)', async ({ page }) => {
    const sent: string[] = [];
    await startCount(page, { json: heard }, sent);
    await page.getByTestId('voice-transcript').fill("Tito's two in the well. Campari 1.7. Tito's three in back. Miller Lite two cases and six. Grey Goose one.");
    await page.getByTestId('voice-read').click();

    await expect(page.getByTestId('voice-review-summary')).toContainText('Heard 5 bottles, 1 not matched to your list');
    await expect(page.getByTestId('voice-review-totals')).toContainText("Tito's Handmade Vodka: 5 bottles + .5 open (said 2 times, added up)");
    await expect(page.getByTestId('voice-review-totals')).toContainText('Miller Lite: 2 cases + 6 loose');
    expect(sent[0]).toContain('Grey Goose one');

    await page.getByTestId('voice-review-apply').click();
    await expect(page.getByTestId('voice-filled')).toHaveText('Filled in 3 bottles. Check them below, then save.');
    await expect(row(page, "Tito's Handmade Vodka").getByTestId('count-full')).toHaveValue('5');
    await expect(row(page, "Tito's Handmade Vodka").getByTestId('count-partial')).toHaveValue('0.5');
    await expect(row(page, 'Campari').getByTestId('count-full')).toHaveValue('1');
    await expect(row(page, 'Campari').getByTestId('count-partial')).toHaveValue('0.7');
    await expect(row(page, 'Miller Lite').getByTestId('count-full')).toHaveValue('2');
    await expect(row(page, 'Miller Lite').getByTestId('count-partial')).toHaveValue('6');
  });

  test('a wrong match can be changed, or left out, before filling in', async ({ page }) => {
    await startCount(page, { json: heard });
    await page.getByTestId('voice-transcript').fill('the count');
    await page.getByTestId('voice-read').click();
    // "grey goose" isn't on the list; the bartender says it was really Tito's.
    await page.getByLabel('Heard 5 is').selectOption({ label: "Tito's Handmade Vodka" });
    await page.getByLabel('Heard 2 is').selectOption({ label: 'Not on my list' });
    await page.getByTestId('voice-review-apply').click();
    await expect(row(page, "Tito's Handmade Vodka").getByTestId('count-full')).toHaveValue('6');
    await expect(row(page, 'Campari').getByTestId('count-full')).toHaveValue('');
  });

  test('the microphone writes what it hears into the box as you talk', async ({ page }) => {
    // A stand-in for the phone's speech-to-text that "hears" one sentence.
    await page.addInitScript(() => {
      class FakeRecognition {
        continuous = false;
        interimResults = false;
        lang = '';
        onresult: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        start() {
          setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "Tito's three and a half" } }] }), 50);
        }
        stop() {
          setTimeout(() => this.onend?.(), 10);
        }
      }
      const w = window as unknown as { SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
      w.SpeechRecognition = FakeRecognition;
      w.webkitSpeechRecognition = FakeRecognition;
    });
    const sent: string[] = [];
    await startCount(page, { json: { lines: [heard.lines[0]] } }, sent);
    await page.getByTestId('voice-mic').click();
    await expect(page.getByTestId('voice-mic')).toHaveText(/Listening/);
    await expect(page.getByTestId('voice-transcript')).toHaveValue("Tito's three and a half.");
    await page.getByTestId('voice-read').click();
    await expect(page.getByTestId('voice-review')).toBeVisible();
    expect(sent[0]).toBe("Tito's three and a half.");
  });

  test('a failed read says why and keeps what was said', async ({ page }) => {
    await startCount(page, { status: 502, json: { error: "Couldn't read that count. Try again, or count on the sheet." } });
    await page.getByTestId('voice-transcript').fill("Tito's two");
    await page.getByTestId('voice-read').click();
    await expect(page.getByTestId('voice-error')).toHaveText("Couldn't read that count. Try again, or count on the sheet.");
    await expect(page.getByTestId('voice-transcript')).toHaveValue("Tito's two");
  });

  test('reading a voice count requires signing in', async ({ request }) => {
    const res = await request.post('/api/inventory/voice', { data: { transcript: "Tito's two" } });
    expect([401, 503]).toContain(res.status());
    expect((await res.json()).error).toBeTruthy();
  });
});
