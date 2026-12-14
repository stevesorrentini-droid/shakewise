'use client';

import { useEffect, useRef, useState } from 'react';
import type { SaleLine } from '@/lib/inventory';
import type { Drink } from '@/lib/sales-report';
import { parseAmount } from '@/lib/parse';
import SalesUpload from './SalesUpload';

/**
 * The POS sales card before there are two counts to compare: the report can go in any time, and
 * it's kept (in the count in progress, so it autosaves to the account) for the next count saved.
 * Variance shows once that count closes the period.
 */
export default function PendingSales({
  drinks,
  sales,
  onChange,
  lastCountDate,
  focusKey = 0,
  canChange = true,
}: {
  drinks: Drink[];
  sales: SaleLine[];
  onChange: (sales: SaleLine[]) => void;
  /** The one count so far, as a date to show, or null with no count yet. */
  lastCountDate: string | null;
  /** Goes up each time an "Upload sales report" button is pressed: bring the card into view. */
  focusKey?: number;
  canChange?: boolean;
}) {
  const [sold, setSold] = useState<Record<string, string>>(() => Object.fromEntries(sales.map((s) => [s.key, String(s.sold)])));
  const [showManual, setShowManual] = useState(sales.length > 0);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusKey > 0) card.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusKey]);

  function salesFrom(typed: Record<string, string>): SaleLine[] {
    return drinks
      .map((d) => ({ key: d.key, name: d.name, sold: Math.max(0, Math.floor(parseAmount(typed[d.key] ?? '') ?? 0)) }))
      .filter((s) => s.sold > 0);
  }

  /** A box was left: keep what's typed, if it changed. */
  function keep() {
    const next = salesFrom(sold);
    const same = (list: SaleLine[]) => JSON.stringify(list.map((l) => [l.key, l.sold]).sort());
    if (same(next) !== same(sales)) onChange(next);
  }

  const entered = sales.length;
  return (
    <div ref={card} className="flex scroll-mt-4 flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="pending-sales">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-serif text-2xl text-cream">Sales from your POS</h3>
        <span className={'text-sm ' + (entered > 0 ? 'text-good' : 'text-muted')} data-testid="pending-sales-status">
          {entered > 0 ? `${entered} ${entered === 1 ? 'drink' : 'drinks'} kept for your next count` : 'Not added yet'}
        </span>
      </div>
      <p className="text-sm text-muted">
        {lastCountDate
          ? `Upload the product mix or item sales report from ${lastCountDate} to now. It's kept with your next count, and when you save that count the variance shows what your sales don't explain.`
          : "Upload the product mix or item sales report whenever you have it. It's kept with your next count. Variance (what was poured against what was sold) shows once you have two counts."}
      </p>
      {canChange ? (
        <>
          <SalesUpload
            drinks={drinks}
            onApply={(fromReport) => {
              const typed = Object.fromEntries(Object.entries(fromReport).map(([key, n]) => [key, String(n)]));
              setSold(typed);
              setShowManual(true);
              onChange(salesFrom(typed));
            }}
          />
          <details
            className="rounded-lg border border-line p-3"
            open={showManual}
            onToggle={(e) => setShowManual((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className="cursor-pointer text-sm text-cream" data-testid="pending-sales-manual-toggle">
              {entered > 0 ? 'Drinks sold (saved as you type)' : 'Or type drinks sold by hand'}
            </summary>
            <p className="mt-2 text-xs text-muted">Cocktails count the bottles linked in their spec. Each number saves when you tap off its box.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {drinks.map((d) => (
                <label key={d.key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 text-cream">
                    {d.name} <span className="text-xs text-muted">{d.detail}</span>
                  </span>
                  <input
                    className="w-20 shrink-0 rounded-md border border-line bg-raised px-2 py-1 text-right tabular-nums text-cream focus:border-brass focus:outline-none"
                    inputMode="numeric"
                    placeholder="0"
                    value={sold[d.key] ?? ''}
                    onChange={(e) => setSold((s) => ({ ...s, [d.key]: e.target.value.replace(/[^\d]/g, '') }))}
                    onBlur={keep}
                    aria-label={`${d.name} sold`}
                    data-testid="pending-sales-input"
                  />
                </label>
              ))}
            </div>
          </details>
        </>
      ) : (
        <p className="text-xs text-muted">Sales go on the count by whoever saves it, or a manager.</p>
      )}
    </div>
  );
}
