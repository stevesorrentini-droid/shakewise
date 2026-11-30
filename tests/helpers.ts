import type { Page } from '@playwright/test';

/**
 * Waits until the page is interactive (React has "hydrated").
 * Typing before that can be lost, especially in Safari, which made tests flaky.
 */
export async function waitForApp(page: Page): Promise<void> {
  await page.locator('[data-hydrated="true"]').waitFor();
}

/** Opens a page and waits until it's ready to use. */
export async function openApp(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await waitForApp(page);
}
