import { test, expect, type Page } from '@playwright/test';
import { mockEmptyTables, openApp, ref, signInAs } from './helpers';

/** The Feedback button at the bottom of every page: a short note, saved and emailed to Steven. */

async function mockFeedback(page: Page, reply: { status?: number; json: unknown } = { json: { ok: true } }) {
  const sent: { body: Record<string, unknown>; auth: string | null }[] = [];
  await page.route('**/api/feedback', (r) => {
    sent.push({ body: r.request().postDataJSON(), auth: r.request().headers()['authorization'] ?? null });
    return r.fulfill({ status: reply.status ?? 200, json: reply.json });
  });
  return sent;
}

test.describe('Feedback', () => {
  test('signed out: write a note, add an email if you want a reply, send', async ({ page }) => {
    const sent = await mockFeedback(page);
    await openApp(page);
    await page.getByTestId('feedback-open').click();
    await expect(page.getByTestId('feedback-dialog')).toBeVisible();
    await expect(page.getByTestId('feedback-message')).toBeFocused();
    await expect(page.getByTestId('feedback-send')).toBeDisabled();

    await page.getByTestId('feedback-message').fill('Can you add a keg yield calculator?');
    await page.getByTestId('feedback-email').fill('mike@bar.com');
    await page.getByTestId('feedback-send').click();
    await expect(page.getByTestId('feedback-thanks')).toContainText('It went straight to Steven');
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ message: 'Can you add a keg yield calculator?', email: 'mike@bar.com', website: '' });
    expect(typeof sent[0].body.context).toBe('string');
    expect(sent[0].auth).toBeNull();
  });

  test('a problem sending says why and keeps what was written', async ({ page }) => {
    await mockFeedback(page, { status: 429, json: { error: "That's plenty for today. Thank you! Send more tomorrow." } });
    await openApp(page);
    await page.getByTestId('feedback-open').click();
    await page.getByTestId('feedback-message').fill('One more idea');
    await page.getByTestId('feedback-send').click();
    await expect(page.getByTestId('feedback-error')).toHaveText("That's plenty for today. Thank you! Send more tomorrow.");
    await expect(page.getByTestId('feedback-message')).toHaveValue('One more idea');
  });

  test('Escape closes it', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('feedback-open').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('feedback-dialog')).toHaveCount(0);
  });
});

test.describe('Feedback and the welcome email (signed in)', () => {
  test.skip(!ref, 'Supabase is not configured in .env.local');

  test('signed in, feedback goes as the account, with no email box', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockEmptyTables(page);
    const sent = await mockFeedback(page);
    await openApp(page);
    await page.getByTestId('feedback-open').click();
    await expect(page.getByTestId('feedback-email')).toHaveCount(0);
    await page.getByTestId('feedback-message').fill('Love the batch sheets');
    await page.getByTestId('feedback-send').click();
    await expect(page.getByTestId('feedback-thanks')).toBeVisible();
    expect(sent[0].auth).toMatch(/^Bearer /);
  });

  test('after sign-in, the welcome email is asked for once per account in this browser', async ({ page }) => {
    await signInAs(page, 'owner@testbar.com');
    await mockEmptyTables(page);
    const asked: (string | null)[] = [];
    await page.route('**/api/welcome', (r) => {
      asked.push(r.request().headers()['authorization'] ?? null);
      return r.fulfill({ json: { sent: true } });
    });
    await openApp(page);
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toMatch(/^Bearer /);
    await page.reload();
    await page.getByTestId('plan-badge').waitFor();
    await page.waitForTimeout(500);
    expect(asked).toHaveLength(1);
  });
});
