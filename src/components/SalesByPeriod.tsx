'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import type { InventoryCount, SaleLine } from '@/lib/inventory';
import { periodForReport, periodLabel, reportLabel, salesFromSold, salesPeriods } from '@/lib/sales-periods';
import type { Drink } from '@/lib/sales-report';
import { countDate } from './CountResults';
import SalesUpload from './SalesUpload';

type Pending = { sales: SaleLine[]; from: string; to: string; matched: boolean };

/**
 * POS sales on Inventory once there are two counts: the latest period up top, a report for any
 * period (it goes on the count that closes it, found by the dates printed on the report), and every
 * period with what's entered, so missing sales can be filled in going back.
 */
export default function SalesByPeriod({
  counts,
  drinks,
  onSave,
  onOpen,
  canUpload,
}: {
  /** Oldest first, at least two. */
  counts: InventoryCount[];
  drinks: Drink[];
  onSave: (countId: string, sales: SaleLine[]) => Promise<void>;
  onOpen: (countId: string) => void;
  canUpload: boolean;
}) {
  const periods = salesPeriods(counts);
  const latest = counts[counts.length - 1];
  const previous = counts[counts.length - 2];
  const [pending, setPending] = useState<Pending | null>(null);
  const [target, setTarget] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'saving' } | { kind: 'saved'; countId: string } | { kind: 'error'; text: string }>({ kind: 'idle' });
  const [showAll, setShowAll] = useState(false);
  if (!latest || !previous) return null;

  const entered = latest.sales.length;
  const targetPeriod = periods.find((p) => p.countId === target);
  const missing = periods.filter((p) => p.drinks === 0).length;

  async function save() {
    if (!pending || !targetPeriod) return;
    setState({ kind: 'saving' });
    try {
      await onSave(targetPeriod.countId, pending.sales);
      track('sales_report_placed', { matched: pending.matched, latest: targetPeriod.countId === latest.id, drinks: pending.sales.length });
      setPending(null);
      setState({ kind: 'saved', countId: targetPeriod.countId });
    } catch (e) {
      setState({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save. Try again.' });
    }
  }

  const saved = state.kind === 'saved' ? periods.find((p) => p.countId === state.countId) : undefined;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-4" data-testid="sales-shortcut">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-cream">POS sales report</p>
          <p className="text-sm text-muted">
            {countDate(previous.countedAt)} to {countDate(latest.countedAt)}
            {entered > 0 ? ` · ${entered} ${entered === 1 ? 'drink' : 'drinks'} entered` : ' · not added yet'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpen(latest.id)}
          className={
            entered > 0
              ? 'rounded-md border border-brass px-4 py-2 text-sm font-medium text-brass hover:bg-brass/10'
              : 'rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink'
          }
          data-testid="sales-shortcut-open"
        >
          {entered > 0 ? 'See or replace sales' : 'Upload sales report'}
        </button>
      </div>

      {canUpload && (
        <div className="flex flex-col gap-1 border-t border-line pt-3" data-testid="sales-any-period">
          <p className="text-sm text-cream">A report for an earlier period?</p>
          <p className="text-xs text-muted">
            Upload it here. It goes on the count that closes the dates printed on the report, so going back fills in each period’s
            variance and the monthly %.
          </p>
          <SalesUpload
            drinks={drinks}
            applyLabel={(n) => `Use ${n} drink${n === 1 ? '' : 's'} sold`}
            onApply={(sold, dates) => {
              const match = periodForReport(periods, dates.from, dates.to);
              setPending({ sales: salesFromSold(sold, drinks), ...dates, matched: Boolean(match) });
              setTarget(match?.countId ?? latest.id);
              setState({ kind: 'idle' });
            }}
          />
        </div>
      )}

      {pending && (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-3" data-testid="sales-period-pick">
          <p className="text-sm text-cream" data-testid="sales-period-match">
            {pending.from
              ? pending.matched
                ? `The report covers ${reportLabel(pending.from, pending.to)}: that's your ${periodLabel(targetPeriod ?? periods[0])} period.`
                : `The report covers ${reportLabel(pending.from, pending.to)}, which doesn't line up with a period between your counts. Pick the one it belongs to.`
              : 'No dates on the report. Pick the period it covers.'}
          </p>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Goes on
            <select
              className="rounded-md border border-line bg-raised px-2 py-1.5 text-sm text-cream focus:border-brass focus:outline-none"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              data-testid="sales-period-select"
            >
              {periods.map((p) => (
                <option key={p.countId} value={p.countId}>
                  {periodLabel(p)}
                  {p.drinks > 0 ? ` · ${p.drinks} ${p.drinks === 1 ? 'drink' : 'drinks'} entered` : ' · no sales yet'}
                </option>
              ))}
            </select>
          </label>
          {targetPeriod && targetPeriod.drinks > 0 && (
            <p className="text-xs text-warn" data-testid="sales-period-replaces">
              This replaces the {targetPeriod.drinks} {targetPeriod.drinks === 1 ? 'drink' : 'drinks'} already on that period.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void save()}
              disabled={state.kind === 'saving' || !targetPeriod || pending.sales.length === 0}
              className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
              data-testid="sales-period-save"
            >
              {state.kind === 'saving' ? 'Saving…' : `Save to ${targetPeriod ? periodLabel(targetPeriod) : 'this period'}`}
            </button>
            <button type="button" onClick={() => setPending(null)} className="-my-1 py-1 text-sm text-muted hover:text-cream">
              Cancel
            </button>
          </div>
        </div>
      )}
      {state.kind === 'error' && (
        <p className="text-sm text-bad" data-testid="sales-period-error">
          {state.text}
        </p>
      )}
      {saved && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-good" data-testid="sales-period-saved">
          Saved to {periodLabel(saved)}.
          <button type="button" onClick={() => onOpen(saved.countId)} className="text-brass underline-offset-2 hover:underline">
            See its variance
          </button>
        </p>
      )}

      {periods.length > 1 && (
        <details className="rounded-lg border border-line p-3" open={showAll} onToggle={(e) => setShowAll((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-sm text-cream" data-testid="sales-periods-toggle">
            Every period ({periods.length}){missing > 0 ? ` · ${missing} without sales` : ''}
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {periods.map((p) => (
              <li key={p.countId} className="flex items-center justify-between gap-3 py-2 text-sm" data-testid="sales-period-row">
                <span className="text-cream">{periodLabel(p)}</span>
                <span className="flex items-center gap-3">
                  <span className={p.drinks > 0 ? 'text-good' : 'text-muted'}>
                    {p.drinks > 0 ? `${p.drinks} ${p.drinks === 1 ? 'drink' : 'drinks'}` : 'No sales yet'}
                  </span>
                  <button type="button" onClick={() => onOpen(p.countId)} className="text-brass underline-offset-2 hover:underline">
                    Open
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
