import { test, expect } from '@playwright/test';
import { movedNotice } from '../../src/lib/unsaved-bottles';

/** The note after signing in with bottles added before: it says exactly what happened to each. */
test.describe('Bottles added before signing in', () => {
  test('new bottles are saved to the account', () => {
    expect(movedNotice(2, 0)).toBe('Saved 2 bottles from before you signed in to your account.');
    expect(movedNotice(1, 0)).toBe('Saved 1 bottle from before you signed in to your account.');
  });

  test('a bottle already on the list keeps its saved price, and the note says so', () => {
    expect(movedNotice(0, 1)).toBe('1 bottle was already on your list, so its saved price stayed.');
    expect(movedNotice(2, 3)).toBe(
      'Saved 2 bottles from before you signed in to your account. 3 bottles were already on your list, so their saved price stayed.',
    );
  });
});
