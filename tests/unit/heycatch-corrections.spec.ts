import { test, expect } from '@playwright/test';
import { correctArticle } from '../../src/content/blog/heycatch-corrections';
import { costPct, formatPct } from '../../src/lib/costing';

const SLUG = 'liquor-inventory-control-buyers-guide-us-bars';
// The passages as HeyCatch sends them.
const HTML =
  "<p>Say a bottle of gin costs you $24 and holds 25 one-oz pours, so cost per oz is $0.96. At a $12 cocktail price with 1.5 oz per drink, the pour cost is $1.44, or 12%. If your count shows 3 of those 25 pours went out as comps or over-pours, you consumed 28 pours' worth ($26.88) but sold only 22 ($264 revenue), putting actual usage-based cost at about 10.2% of sales while your theoretical sits at 12%. Variance tracking against sales reports is how you catch that gap.</p>" +
  '<p>(<a href="https://www.restaurant.org/">Restaurant Uniform System of Accounts</a>)</p>' +
  '<p>Most tools do not push data straight into QuickBooks, so plan on exporting counts, invoice costs, and variance reports and entering them as journal entries or bills yourself. Before you buy, ask.</p>';

test('every correction lands, and nothing else changes', () => {
  const fixed = correctArticle(SLUG, HTML);
  expect(fixed).not.toContain('10.2%');
  expect(fixed).not.toContain('$26.88');
  expect(fixed).toContain('or 12%. If 3 of those 25 ounces');
  expect(fixed).toContain('">Uniform System of Accounts for Restaurants</a>');
  expect(fixed).toContain('others only export files. Before you buy, ask.</p>');
  expect(correctArticle('another-article', HTML)).toBe(HTML);
});

test('the corrected gin sum matches the calculator', () => {
  const drinks = 22 / 1.5;
  expect(drinks.toFixed(1)).toBe('14.7');
  expect(Math.round(drinks * 12)).toBe(176);
  expect(formatPct(costPct(24, drinks * 12))).toBe('13.6%');
});

test('a passage that is not there leaves the article alone', () => {
  expect(correctArticle(SLUG, '<p>New text.</p>')).toBe('<p>New text.</p>');
});
