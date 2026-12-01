import { test, expect } from '@playwright/test';
import { isNewSignIn } from '../../src/lib/analytics';

test.describe('Counting sign-ins', () => {
  test('signing in from signed out counts once', () => {
    expect(isNewSignIn('SIGNED_IN', null, 'u1')).toBe(true);
  });

  test('switching back to a tab you are already signed in on does not count again', () => {
    // Supabase sends SIGNED_IN again each time the tab is shown.
    expect(isNewSignIn('SIGNED_IN', 'u1', 'u1')).toBe(false);
  });

  test('opening the site already signed in does not count', () => {
    expect(isNewSignIn('INITIAL_SESSION', undefined, 'u1')).toBe(false);
    expect(isNewSignIn('SIGNED_IN', undefined, 'u1')).toBe(false);
  });

  test('token refreshes and sign-outs do not count', () => {
    expect(isNewSignIn('TOKEN_REFRESHED', 'u1', 'u1')).toBe(false);
    expect(isNewSignIn('SIGNED_OUT', 'u1', null)).toBe(false);
  });
});
