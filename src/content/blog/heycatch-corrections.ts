/**
 * Fixes to articles written in HeyCatch. HeyCatch locks an article once it's published, so mistakes
 * found later are corrected here, each time the article is shown. `find` is the article's own HTML,
 * word for word; if HeyCatch's text ever changes, that fix is skipped and logged.
 */
export const CORRECTIONS: Record<string, { why: string; find: string; replace: string }[]> = {
  'liquor-inventory-control-buyers-guide-us-bars': [
    {
      why: 'The sum was wrong: it had over-pours lowering the pour cost.',
      find: "If your count shows 3 of those 25 pours went out as comps or over-pours, you consumed 28 pours' worth ($26.88) but sold only 22 ($264 revenue), putting actual usage-based cost at about 10.2% of sales while your theoretical sits at 12%. Variance tracking against sales reports is how you catch that gap.",
      replace:
        "If 3 of those 25 ounces go out as comps or over-pours, you still used the whole $24 bottle but sold only 22 oz of it. That's about 14.7 drinks, or $176 in sales. Your actual pour cost is 13.6%, not the 12% you planned for. Comparing your count to your sales reports is how you catch that gap.",
    },
    {
      why: 'Some tools do connect to QuickBooks (WISK, MarketMan).',
      find: 'Most tools do not push data straight into QuickBooks, so plan on exporting counts, invoice costs, and variance reports and entering them as journal entries or bills yourself.',
      replace: 'Some tools connect to QuickBooks directly, sometimes as a paid add-on, and others only export files.',
    },
    // The audit's self-contained check: a paragraph should still make sense quoted on its own, so its
    // first sentence names its subject instead of leaning on "it", "the one" or the heading above.
    {
      why: 'Self-contained: name the integration and say what variance needs.',
      find: 'The integration that matters most is the one that passes sales data out of your POS, because variance tracking is meaningless without it.',
      replace:
        'The POS integration that matters most for liquor inventory control is the one that passes item sales out of your POS, because variance tracking needs those sales.',
    },
    {
      why: 'Self-contained: say whose bill grows.',
      find: 'The usual drivers are add-on modules, per-user seats, onboarding fees, and annual-only contracts that lock you in.',
      replace:
        'The bill for liquor inventory software usually grows through add-on modules, per-user seats, onboarding fees, and annual-only contracts that lock you in.',
    },
    {
      why: 'Self-contained: "the quiet one" only makes sense under its heading.',
      find: 'Over-pouring is the quiet one:',
      replace: 'Over-pouring is the quietest source of shrinkage:',
    },
    {
      why: 'Self-contained: the FAQ answer opened with a bare "No."',
      find: 'No. Several tools count by weight or by eye',
      replace: 'No special hardware is needed to count a bar. Several tools count by weight or by eye',
    },
    {
      why: 'Self-contained: say what gets harder instead of "It".',
      find: 'A spreadsheet handles one count fine. It struggles when',
      replace: 'A spreadsheet handles one count fine. Week-to-week inventory tracking gets harder when',
    },
    {
      why: "The guide's real name.",
      find: 'Restaurant Uniform System of Accounts',
      replace: 'Uniform System of Accounts for Restaurants',
    },
  ],
};

export function correctArticle(slug: string, html: string): string {
  return (CORRECTIONS[slug] ?? []).reduce((text, fix) => {
    if (!text.includes(fix.find)) {
      console.warn(`Blog correction not applied to ${slug}: "${fix.find.slice(0, 40)}…" isn't in the article.`);
      return text;
    }
    return text.replace(fix.find, () => fix.replace);
  }, html);
}
