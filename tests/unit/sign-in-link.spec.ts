import { test, expect } from '@playwright/test';
import {
  BROKEN_LINK_MESSAGE,
  EXPIRED_LINK_MESSAGE,
  inAppBrowserName,
  isSignInHash,
  parseSignInLink,
  scrubEventProperties,
  scrubSignInTokens,
} from '../../src/lib/sign-in-link';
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

test.describe('Sign-in tokens never reach analytics', () => {
  const link = 'https://www.shakewise.app/#access_token=eyJhbGci.abc.def&expires_at=1&refresh_token=r3fr3sh&token_type=bearer&type=magiclink';

  test('a sign-in link is recognised; ordinary anchors are not', () => {
    expect(isSignInHash('#access_token=a&refresh_token=b')).toBe(true);
    expect(isSignInHash('#error=access_denied&error_code=otp_expired')).toBe(true);
    expect(isSignInHash('#menu')).toBe(false);
    expect(isSignInHash('')).toBe(false);
  });

  test('tokens are cut out of page addresses', () => {
    expect(scrubSignInTokens(link)).toBe('https://www.shakewise.app/');
    expect(scrubSignInTokens('https://x.app/?refresh_token=abc&utm_source=ig')).toBe('https://x.app/?refresh_token=[removed]&utm_source=ig');
    expect(scrubSignInTokens('https://www.shakewise.app/?utm_source=ig')).toBe('https://www.shakewise.app/?utm_source=ig');
  });

  test('every address in an event is scrubbed, including person properties', () => {
    const props = scrubEventProperties({
      $current_url: link,
      $referrer: link,
      plan: 'free',
      count: 3,
      $set_once: { $initial_current_url: link },
    });
    expect(JSON.stringify(props)).not.toMatch(/eyJhbGci|r3fr3sh/);
    expect(props.plan).toBe('free');
    expect(props.count).toBe(3);
  });
});

test.describe('Apps with their own browser', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

  test('Instagram, Facebook, TikTok and friends are spotted', () => {
    expect(inAppBrowserName(`${iphone} Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)`)).toBe('Instagram');
    expect(inAppBrowserName(`${iphone} [FBAN/FBIOS;FBAV/480.0.0.40.110;FBBV/1]`)).toBe('Facebook');
    expect(inAppBrowserName(`${iphone} [FBAN/MessengerForiOS;FBAV/480.0]`)).toBe('Messenger');
    expect(inAppBrowserName(`${iphone} musical_ly_37.2.0 BytedanceWebview/d8a21c6`)).toBe('TikTok');
    expect(inAppBrowserName(`${iphone} Barcelona 357.0.0.25.101`)).toBe('Threads');
  });

  test('Safari and Chrome are not', () => {
    expect(inAppBrowserName(`${iphone} Version/18.1 Mobile/15E148 Safari/604.1`)).toBeNull();
    expect(inAppBrowserName('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBeNull();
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
    const save = savePriceItem(goneDb('PGRST116'), item, 'venue-1');
    await expect(save).rejects.toBeInstanceOf(RemovedElsewhereError);
    await expect(save).rejects.toThrow('Buffalo Trace was removed on another device, so your change wasn’t saved. Your list is up to date now.');
  });

  test('other database errors are not mistaken for it', async () => {
    await expect(savePriceItem(goneDb('42501'), item, 'venue-1')).rejects.not.toBeInstanceOf(RemovedElsewhereError);
  });
});
