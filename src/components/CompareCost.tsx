'use client';

import { useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import type { SavedCocktail } from '@/lib/cocktails';
import { CATEGORIES, compareWithSheets, costPct, usedShares, type Bucket, type CategoryPick, type Grain } from '@/lib/compare';
import { formatMoney, formatPct } from '@/lib/costing';
import { INVENTORY_CATEGORY_LABEL, type InventoryCount } from '@/lib/inventory';
import type { PriceCategory, PriceItem } from '@/lib/price-list';
import type { MonthTotals } from '@/lib/month-totals';

const GRAINS: { value: Grain; label: string }[] = [
  { value: 'month', label: 'Monthly' },
  { value: 'quarter', label: 'Quarterly' },
  { value: 'year', label: 'Yearly' },
];

/** One hue per category, always the same (validated categorical slots 1 to 4, dark steps). */
const CATEGORY_COLOR: Record<PriceCategory, string> = { spirit: '#338ced', wine: '#e76624', sake: '#00a888', beer: '#d28e05' };

/** How many months, quarters or years the chart shows at once (the newest). */
const SHOWN = 12;

/**
 * Compare beverage cost % month to month, quarter to quarter or year to year, for all drinks or one
 * category, and see where the money went in any one of them. Bars, not a pie: lengths compare at a
 * glance, and every bar is a % on the same scale.
 */
export default function CompareCost({
  counts,
  cocktails,
  items,
  sheets = [],
}: {
  counts: InventoryCount[];
  cocktails: SavedCocktail[];
  items: PriceItem[];
  /** Months entered from the bar's own sheet (Add a past month). */
  sheets?: MonthTotals[];
}) {
  const [grain, setGrain] = useState<Grain>('month');
  const [category, setCategory] = useState<CategoryPick>('all');
  const [picked, setPicked] = useState<string | null>(null);

  const buckets = useMemo(() => compareWithSheets(counts, cocktails, items, grain, sheets).slice(-SHOWN), [counts, cocktails, items, grain, sheets]);
  const present = CATEGORIES.filter((c) => buckets.some((b) => b.used[c] > 0.005));
  const shownCategory: CategoryPick = category === 'all' || present.includes(category) ? category : 'all';
  const selected = buckets.find((b) => b.key === picked) ?? buckets[buckets.length - 1];
  if (!selected) return null;

  const pcts = buckets.map((b) => costPct(b, shownCategory));
  const top = niceTop(Math.max(0, ...pcts.map((p) => p ?? 0)));
  const categoryName = shownCategory === 'all' ? 'All drinks' : INVENTORY_CATEGORY_LABEL[shownCategory];
  const selectedPct = costPct(selected, shownCategory);
  const shares = usedShares(selected);

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-panel p-4" data-testid="compare">
      <div className="flex flex-col gap-1">
        <p className="font-serif text-2xl text-cream">Compare beverage cost</p>
        <p className="text-xs text-muted">What went out of the bottles, at cost, over what those drinks sold for. Tap a bar for its details.</p>
      </div>

      {/* Filters, one row above the chart. */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="Compare by">
          {GRAINS.map((g) => (
            <button
              key={g.value}
              type="button"
              aria-pressed={grain === g.value}
              onClick={() => {
                setGrain(g.value);
                setPicked(null);
                track('compare_changed', { grain: g.value, category: shownCategory });
              }}
              className={'rounded px-3 py-1.5 text-sm ' + (grain === g.value ? 'bg-brass text-ink' : 'text-cream hover:text-brass')}
              data-testid={`compare-grain-${g.value}`}
            >
              {g.label}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Category
          <select
            className="rounded-md border border-line bg-raised px-3 py-1.5 text-sm text-cream focus:border-brass focus:outline-none"
            value={shownCategory}
            onChange={(e) => {
              setCategory(e.target.value as CategoryPick);
              track('compare_changed', { grain, category: e.target.value });
            }}
            data-testid="compare-category"
          >
            <option value="all">All drinks</option>
            {present.map((c) => (
              <option key={c} value={c}>
                {INVENTORY_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <BarChart buckets={buckets} pcts={pcts} top={top} selectedKey={selected.key} onPick={setPicked} label={`${categoryName} beverage cost %`} />

      {/* The picked bar: its numbers, and where the money went. */}
      <div className="flex flex-col gap-3 border-t border-line pt-3" data-testid="compare-detail">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-cream">
            {selected.label} · {categoryName}
          </p>
          <p className="font-serif text-3xl tabular-nums text-cream" data-testid="compare-pct">
            {selectedPct === null ? '—' : formatPct(selectedPct)}
          </p>
        </div>
        <p className="text-xs text-muted" data-testid="compare-detail-numbers">
          {formatMoney(selected.usedWithSales[shownCategory])} used on {formatMoney(selected.sales[shownCategory])} of sales
          {selected.periodsWithoutSales > 0
            ? ` · ${selected.periodsWithoutSales} of ${selected.periods} count periods have no sales yet and are left out`
            : ''}
          {selectedPct === null && selected.sales[shownCategory] <= 0.005 ? ' · add POS sales (and sell prices) to see the %' : ''}
        </p>
        {(selected.sheetMonths ?? 0) > 0 && (
          <p className="text-xs text-muted" data-testid="compare-from-sheet">
            {selected.sheetMonths === selected.periods
              ? 'From your sheet'
              : `${selected.sheetMonths} ${selected.sheetMonths === 1 ? 'month' : 'months'} from your sheet, the rest from counts`}
            {shownCategory === 'all' ? '.' : '. A sheet gives one cost for all drinks, so its months show under All drinks only.'}
          </p>
        )}

        {shares.length > 0 && (
          <div className="flex flex-col gap-2" data-testid="compare-shares">
            <p className="text-sm text-cream">Where it went: {formatMoney(shares.reduce((s, x) => s + x.value, 0))} used</p>
            <div className="flex h-4 w-full gap-[2px] overflow-hidden rounded" aria-hidden="true">
              {shares.map((s) => (
                <div key={s.category} style={{ width: `${s.share * 100}%`, background: CATEGORY_COLOR[s.category] }} />
              ))}
            </div>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              {shares.map((s) => (
                <li key={s.category} className="flex items-center gap-2" data-testid="compare-share">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: CATEGORY_COLOR[s.category] }} aria-hidden="true" />
                  <span className="text-cream">{INVENTORY_CATEGORY_LABEL[s.category]}</span>
                  <span className="tabular-nums text-muted">
                    {Math.round(s.share * 100)}% · {formatMoney(s.value)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <details className="rounded-lg border border-line p-3">
        <summary className="cursor-pointer text-sm text-cream" data-testid="compare-table-toggle">
          See the numbers
        </summary>
        <table className="mt-2 w-full text-sm tabular-nums" data-testid="compare-table">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 font-normal">{{ month: 'Month', quarter: 'Quarter', year: 'Year' }[grain]}</th>
              <th className="py-1 text-right font-normal">Used</th>
              <th className="py-1 text-right font-normal">Sales</th>
              <th className="py-1 text-right font-normal">Cost %</th>
            </tr>
          </thead>
          <tbody>
            {[...buckets].reverse().map((b, i) => {
              const p = pcts[buckets.length - 1 - i];
              return (
                <tr key={b.key} className="border-t border-line" data-testid="compare-row">
                  <td className="py-1 text-cream">{b.label}</td>
                  <td className="py-1 text-right text-cream">{formatMoney(b.usedWithSales[shownCategory])}</td>
                  <td className="py-1 text-right text-cream">{formatMoney(b.sales[shownCategory])}</td>
                  <td className="py-1 text-right text-cream">{p === null ? '—' : formatPct(p)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Under a bar: "Aug" (with the year under the first bar and each January), "Q4", or "2026". */
function axisLabel(key: string, previous: string | undefined): { main: string; year: string | null } {
  const year = key.slice(0, 4);
  const newYear = !previous || previous.slice(0, 4) !== year;
  const q = key.match(/^\d{4}-Q(\d)$/);
  if (q) return { main: `Q${q[1]}`, year: newYear ? year : null };
  const m = key.match(/^(\d{4})-(\d{2})$/);
  if (m) {
    const main = new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString(undefined, { month: 'short' });
    return { main, year: newYear ? year : null };
  }
  return { main: key, year: null };
}

/** The top of the scale: a round 10% step above the highest bar (at least 10%). */
function niceTop(max: number): number {
  return Math.max(0.1, Math.ceil((max * 1.1) / 0.1) * 0.1);
}

/** Cost % as columns on one scale; a month with no sales shows as a dashed outline. */
function BarChart({
  buckets,
  pcts,
  top,
  selectedKey,
  onPick,
  label,
}: {
  buckets: Bucket[];
  pcts: (number | null)[];
  top: number;
  selectedKey: string;
  onPick: (key: string) => void;
  label: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const ticks = [top, top / 2, 0];
  return (
    <figure className="flex flex-col gap-1" aria-label={label} data-testid="compare-chart">
      <div className="flex gap-2">
        {/* y axis: recessive */}
        <div className="relative h-44 w-10 shrink-0 text-right text-[11px] tabular-nums text-muted" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / top) * 100}%` }}>
              {Math.round(t * 100)}%
            </span>
          ))}
        </div>
        <div className="relative h-44 min-w-0 flex-1">
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-line/60" style={{ top: `${(1 - t / top) * 100}%` }} aria-hidden="true" />
          ))}
          <div className="absolute inset-0 flex items-end gap-1.5">
            {buckets.map((b, i) => {
              const p = pcts[i];
              const on = b.key === selectedKey;
              const tip = hover === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onPick(b.key)}
                  onMouseEnter={() => setHover(b.key)}
                  onMouseLeave={() => setHover((h) => (h === b.key ? null : h))}
                  onFocus={() => setHover(b.key)}
                  onBlur={() => setHover((h) => (h === b.key ? null : h))}
                  aria-pressed={on}
                  aria-label={`${b.label}: ${p === null ? 'no sales yet' : formatPct(p)}`}
                  className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                  data-testid="compare-bar"
                  data-key={b.key}
                >
                  {p === null ? (
                    <span className="h-3 w-full max-w-10 rounded-t border border-dashed border-muted/60" aria-hidden="true" />
                  ) : (
                    <span
                      className={'w-full max-w-10 rounded-t transition-colors ' + (on ? 'bg-brass' : 'bg-brass/45 group-hover:bg-brass/70')}
                      style={{ height: `${Math.max(1, (p / top) * 100)}%` }}
                      aria-hidden="true"
                    />
                  )}
                  {(tip || (on && p !== null)) && (
                    <span
                      className="pointer-events-none absolute z-10 -translate-y-1 whitespace-nowrap rounded border border-line bg-ink px-1.5 py-0.5 text-[11px] tabular-nums text-cream"
                      style={{ bottom: `${p === null ? 12 : Math.max(1, (p / top) * 100)}%` }}
                    >
                      {p === null ? 'No sales yet' : formatPct(p)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex gap-2" aria-hidden="true">
        <div className="w-10 shrink-0" />
        <div className="flex min-w-0 flex-1 gap-1.5">
          {buckets.map((b, i) => {
            const { main, year } = axisLabel(b.key, buckets[i - 1]?.key);
            return (
              <span key={b.key} className={'flex min-w-0 flex-1 flex-col items-center text-[11px] leading-tight ' + (b.key === selectedKey ? 'text-cream' : 'text-muted')}>
                <span className="truncate">{main}</span>
                {year && <span className="truncate text-[10px] text-muted">{year}</span>}
              </span>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
