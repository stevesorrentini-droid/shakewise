import { test, expect } from '@playwright/test';
import { demoCounted, moveDemoEntries, type DemoCount } from '../../src/lib/inventory-demo';

/** A demo count, carried into an account's copies of the demo bottles after signing in. */
const count: DemoCount = {
  note: '',
  savedAt: 0,
  entries: {
    'demo-titos': { full: '3', partial: 0.5, received: '' },
    'demo-campari': { full: '2', partial: 0, received: '' },
    'demo-aperol': { full: '', partial: 0, received: '' }, // touched, then cleared: not counted
  },
};

test('counts only bottles with a number', () => {
  expect(demoCounted(count)).toBe(2);
  expect(demoCounted(null)).toBe(0);
});

test('moves each entry to the new bottle, and drops ones that have no new bottle', () => {
  const moved = moveDemoEntries(count, { 'demo-titos': 'row-1', 'demo-aperol': 'row-3' });
  expect(moved).toEqual({
    'row-1': { full: '3', partial: 0.5, received: '' },
    'row-3': { full: '', partial: 0, received: '' },
  });
});
