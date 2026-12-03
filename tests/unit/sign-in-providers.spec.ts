import { test, expect } from '@playwright/test';
import { parseProviders, providersHere } from '../../src/lib/sign-in-providers';
import { signInErrorFromQuery } from '../../src/lib/sign-in-link';

/** One-tap sign-in: which buttons show where, and errors that come back in the query. */
test.describe('Google and Apple sign-in', () => {
  test('the setting lists the providers to show, in a fixed order', () => {
    expect(parseProviders('google,apple')).toEqual(['google', 'apple']);
    expect(parseProviders(' Apple , GOOGLE ')).toEqual(['google', 'apple']);
    expect(parseProviders('apple')).toEqual(['apple']);
    expect(parseProviders('facebook')).toEqual([]);
    expect(parseProviders(undefined)).toEqual([]);
  });

  test("no Google inside an app's own browser (Google refuses there); Apple stays", () => {
    expect(providersHere(['google', 'apple'], 'Instagram')).toEqual(['apple']);
    expect(providersHere(['google'], 'TikTok')).toEqual([]);
    expect(providersHere(['google', 'apple'], null)).toEqual(['google', 'apple']);
  });

  test('an error sent back in the query is taken out, and the rest of the query kept', () => {
    expect(signInErrorFromQuery('?error=access_denied&error_description=User+cancelled&utm_source=ig')).toEqual({
      hash: 'error=access_denied&error_description=User+cancelled',
      rest: '?utm_source=ig',
    });
    expect(signInErrorFromQuery('?utm_source=ig')).toBeNull();
    expect(signInErrorFromQuery('?error=1')).toBeNull(); // not a sign-in error on its own
  });
});
