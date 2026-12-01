import { test, expect } from '@playwright/test';
import { BROKEN_LINK_MESSAGE, EXPIRED_LINK_MESSAGE, parseSignInLink } from '../../src/lib/sign-in-link';
import { RemovedElsewhereError, savePriceItem, type PriceItemInput } from '../../src/lib/price-list';
import type { SupabaseClient } from '@supabase/supabase-js';

test.describe('Reading the email sign-in link', () => {
  test('a working link gives both tokens', () => {
    expect(parseSignInLink('#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer&type=magiclink')).toEqual({
      kind: 'session',
      accessToken: 'abc',
      refreshToken: 'def',
    });
  });

  test('an expired or used link explains itself', () => {
    expect(parseSignInLink('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toEqual({
      kind: 'error',
      message: EXPIRED_LINK_MESSAGE,
    });
    expect(parseSignInLink('#error=server_error&error_description=Something+broke')).toEqual({ kind: 'error', message: BROKEN_LINK_MESSAGE });
  });

  test('ordinary addresses are left alone', () => {
    expect(parseSignInLink('')).toBeNull();
    expect(parseSignInLink('#')).toBeNull();
    expect(parseSignInLink('#menu')).toBeNull();
    expect(parseSignInLink('#access_token=abc')).toBeNull(); // half a link isn't a session
  });
});

test.describe('Saving a bottle that was deleted on another device', () => {
  /** Just enough of the database client to answer one update the way PostgREST does when the row is gone. */
  const goneDb = (code: string) =>
    ({
      from: () => ({
        update: () => ({
          eq: () => ({ select: () => ({ single: async () => ({ data: null, error: { code, message: 'Cannot coerce the result to a single JSON object' } }) }) }),
        }),
      }),
    }) as unknown as SupabaseClient;

  const item: PriceItemInput = { id: 'bt', name: ' Buffalo Trace ', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 26.5, units_per_case: null };

  test('says plainly what happened instead of a database message', async () => {
    const save = savePriceItem(goneDb('PGRST116'), item);
    await expect(save).rejects.toBeInstanceOf(RemovedElsewhereError);
    await expect(save).rejects.toThrow('Buffalo Trace was removed on another device, so your change wasn’t saved. Your list is up to date now.');
  });

  test('other database errors are not mistaken for it', async () => {
    await expect(savePriceItem(goneDb('42501'), item)).rejects.not.toBeInstanceOf(RemovedElsewhereError);
  });
});
