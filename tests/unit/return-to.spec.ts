import { test, expect } from '@playwright/test';
import { clearPassAfterSignIn, rememberReturnTo, takeReturnTo, wantsPassAfterSignIn } from '../../src/lib/return-to';

/** Landing back in Inventory after a sign-in that started there (the page reloads on the way back). */
function fakeStorage() {
  const m = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) },
  };
}

test.beforeEach(fakeStorage);

test('a sign-in started in Inventory returns there, once', () => {
  rememberReturnTo('inventory', 1000);
  expect(takeReturnTo(2000)).toBe('inventory');
  expect(takeReturnTo(3000)).toBeNull();
});

test('a sign-in started anywhere else clears an old Inventory one', () => {
  rememberReturnTo('inventory', 1000);
  rememberReturnTo('header', 2000);
  expect(takeReturnTo(3000)).toBeNull();
});

test('an hour later it no longer applies', () => {
  rememberReturnTo('inventory', 0);
  expect(takeReturnTo(61 * 60 * 1000)).toBeNull();
});

test("a sign-in started from Inventory's sales card returns to Inventory too", () => {
  rememberReturnTo('sales_report', 1000);
  expect(takeReturnTo(2000)).toBe('inventory');
});

test('a sign-in started from the header asks for The Pass, until a venue is opened or an hour passes', () => {
  rememberReturnTo('header', 1000);
  expect(wantsPassAfterSignIn(2000)).toBe(true);
  expect(wantsPassAfterSignIn(1000 + 61 * 60 * 1000)).toBe(false);
  clearPassAfterSignIn();
  expect(wantsPassAfterSignIn(2000)).toBe(false);
});

test('a sign-in started mid-task never asks for The Pass', () => {
  rememberReturnTo('header', 1000);
  rememberReturnTo('bottle_import', 1500);
  expect(wantsPassAfterSignIn(2000)).toBe(false);
});
