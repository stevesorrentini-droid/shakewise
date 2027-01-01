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

test('paragraphs open by naming their subject, so they read on their own', () => {
  const html =
    '<p>The integration that matters most is the one that passes sales data out of your POS, because variance tracking is meaningless without it. You need item-level sales.</p>' +
    '<p>The usual drivers are add-on modules, per-user seats, onboarding fees, and annual-only contracts that lock you in.</p>' +
    '<p>Over-pouring is the quiet one: a jigger drifting.</p>' +
    '<p>No. Several tools count by weight or by eye, and some count by voice.</p>' +
    '<p>A spreadsheet handles one count fine. It struggles when prices change.</p>';
  const fixed = correctArticle(SLUG, html);
  expect(fixed).toContain('<p>The POS integration that matters most for liquor inventory control is the one that passes item sales out of your POS');
  expect(fixed).toContain('<p>The bill for liquor inventory software usually grows through');
  expect(fixed).toContain('<p>Over-pouring is the quietest source of shrinkage:');
  expect(fixed).toContain('<p>No special hardware is needed to count a bar. Several tools count');
  expect(fixed).toContain('<p>A spreadsheet handles one count fine. Week-to-week inventory tracking gets harder when prices change.</p>');
  expect(fixed).not.toMatch(/<p>(No\. |It |The usual )/);
});
