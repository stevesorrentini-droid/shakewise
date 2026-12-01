import type { Page } from '@playwright/test';
import fs from 'fs';
import nodePath from 'path';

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

export function supabaseRef(): string | null {
  const fromEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
  let url = fromEnv;
  if (!url) {
    const envFile = nodePath.resolve(__dirname, '../.env.local');
    if (fs.existsSync(envFile)) {
      url = fs.readFileSync(envFile, 'utf8').match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)$/m)?.[1]?.trim();
    }
  }
  return url?.match(/^https:\/\/([^.]+)\.supabase\.co/)?.[1] ?? null;
}

/** The Supabase project ref from .env.local, or null when accounts aren't configured. */
export const ref = supabaseRef();

/** Puts a fake signed-in session into the browser (no real inbox needed). */
export async function signInAs(page: Page, email: string) {
  const session = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: '00000000-0000-0000-0000-000000000001',
      aud: 'authenticated',
      role: 'authenticated',
      email,
      app_metadata: { provider: 'email' },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${ref}-auth-token`, JSON.stringify(session)],
  );
}
