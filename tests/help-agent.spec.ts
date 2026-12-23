import { test, expect, type Page } from '@playwright/test';
import { mockPriceItems, openApp, ref, signInAs } from './helpers';

/**
 * Barback, the help assistant: easy questions answered from its list on the spot (nothing sent),
 * anything else asked of the AI, signed in only.
 */

const answers = (page: Page) => page.getByTestId('help-answer');

/** Counts calls to the help route, and answers them as told. */
async function mockHelp(page: Page, reply: { status?: number; json: Record<string, unknown> } = { json: { answer: 'Open the Negroni on the Cocktails tab: its target is 20%.' } }) {
  const calls: Record<string, unknown>[] = [];
  await page.route('**/api/help', async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  return calls;
}

test.describe('Barback (no account)', () => {
  test('opens from the corner, answers the common questions on the spot, and sends nothing', async ({ page }) => {
    const calls = await mockHelp(page);
    await openApp(page);
    await page.getByTestId('help-open').click();
    await expect(page.getByTestId('help-panel')).toBeVisible();
    await expect(page.getByTestId('help-panel')).toContainText("Hi, I'm Barback.");
    await expect(page.getByTestId('help-input')).toBeFocused();
    await expect(page.getByTestId('help-suggestion')).toHaveCount(4);

    await page.getByTestId('help-suggestion').filter({ hasText: 'What is pour cost %?' }).click();
    await expect(page.getByTestId('help-question')).toHaveText('What is pour cost %?');
    await expect(answers(page).last()).toContainText('divided by what you charge');
    // An asked chip steps aside.
    await expect(page.getByTestId('help-suggestion')).toHaveCount(3);

    await page.getByTestId('help-input').fill('how do i scan an invoice');
    await page.getByTestId('help-send').click();
    await expect(answers(page).last()).toContainText('Tap Scan an invoice');
    expect(calls).toHaveLength(0);
  });

  test('anything off the list asks you to sign in, and still sends nothing', async ({ page }) => {
    const calls = await mockHelp(page);
    await openApp(page);
    await page.getByTestId('help-open').click();
    await page.getByTestId('help-input').fill('why is my negroni over target?');
    await page.getByTestId('help-input').press('Enter');
    await expect(answers(page).last()).toContainText('Sign in at the top of the page');
    await expect(page.getByTestId('help-ask-ai')).toHaveCount(0);
    expect(calls).toHaveLength(0);
  });

  test('closes with ✕ or Escape, and the button comes back', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('help-open').click();
    await page.getByTestId('help-close').click();
    await expect(page.getByTestId('help-panel')).toHaveCount(0);
    await page.getByTestId('help-open').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('help-panel')).toHaveCount(0);
    await expect(page.getByTestId('help-open')).toBeVisible();
  });
});

test.describe('Barback (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  async function setup(page: Page) {
    await signInAs(page, 'owner@testbar.com');
    await mockPriceItems(page, []);
    await page.route(`https://${ref}.supabase.co/rest/v1/{cocktails,subscriptions}**`, (r) => r.fulfill({ json: [] }));
    await openApp(page);
    await page.getByTestId('help-open').click();
  }

  test('a question off the list goes to the AI with your sign-in and the last few messages', async ({ page }) => {
    const calls = await mockHelp(page);
    await setup(page);
    await page.getByTestId('help-suggestion').filter({ hasText: 'How do I count inventory?' }).click();
    await page.getByTestId('help-input').fill('why is my negroni over target?');
    await page.getByTestId('help-send').click();
    await expect(answers(page).last()).toHaveText('Open the Negroni on the Cocktails tab: its target is 20%.');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      question: 'why is my negroni over target?',
      history: [
        { role: 'user', text: 'How do I count inventory?' },
        { role: 'assistant', text: expect.stringContaining('Switch to Inventory') },
      ],
    });
    const sent = page.waitForRequest('**/api/help');
    await page.getByTestId('help-input').fill('and the old fashioned?');
    await page.getByTestId('help-send').click();
    expect((await sent).headers().authorization).toMatch(/^Bearer .+/);
  });

  test('a list answer that missed can go to the AI instead', async ({ page }) => {
    const calls = await mockHelp(page);
    await setup(page);
    await page.getByTestId('help-input').fill('how do I delete a count');
    await page.getByTestId('help-send').click();
    await expect(answers(page).last()).toContainText('tap Delete next to Edit count');
    expect(calls).toHaveLength(0);
    await page.getByTestId('help-ask-ai').click();
    await expect(answers(page)).toHaveCount(2);
    expect(calls).toHaveLength(1);
    expect(calls[0].question).toBe('how do I delete a count');
  });

  test('the daily limit, or the AI being busy, says so in the chat', async ({ page }) => {
    await mockHelp(page, { status: 429, json: { error: "That's 30 questions today, Barback's daily limit." } });
    await setup(page);
    await page.getByTestId('help-input').fill('why is my negroni over target?');
    await page.getByTestId('help-send').click();
    await expect(answers(page).last()).toHaveText("That's 30 questions today, Barback's daily limit.");
  });
});
