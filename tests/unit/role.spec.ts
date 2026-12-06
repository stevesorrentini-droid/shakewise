import { test, expect } from '@playwright/test';
import type { Session } from '@supabase/supabase-js';
import { chosenRole, isRole, resetChosenRole, roleOf, setChosenRole } from '../../src/lib/role';

/** Manager or bartender: kept on the account, shown at once in the tab that chose it. */
const session = (metadata: Record<string, unknown>) => ({ user: { id: 'u1', user_metadata: metadata } }) as unknown as Session;

test.beforeEach(resetChosenRole);

test('the role comes from the account; anything else means it has not been asked yet', () => {
  expect(roleOf(session({ role: 'bartender' }))).toBe('bartender');
  expect(roleOf(session({ role: 'manager' }))).toBe('manager');
  expect(roleOf(session({}))).toBeNull();
  expect(roleOf(session({ role: 'owner' }))).toBeNull();
  expect(roleOf(null)).toBeNull();
  expect(isRole('bartender')).toBe(true);
  expect(isRole(undefined)).toBe(false);
});

test("a choice made in this tab is that person's alone", () => {
  setChosenRole('u1', 'bartender');
  expect(chosenRole('u1')).toBe('bartender');
  expect(chosenRole('u2')).toBeNull();
  expect(chosenRole(null)).toBeNull();
});
