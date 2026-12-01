'use client';

import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import {
  CostingError,
  formatMoney,
  formatPctVsTarget,
  priceCheck,
  type PriceCheck,
} from '@/lib/costing';
import { amountProblem, parseAmount } from '@/lib/parse';
import { track, type CalculatorName } from '@/lib/analytics';

/** Reads what a person typed ("$12", "8.50", " 20 ") as a number, or null if blank or not a number. */
/** Text a person typed -> number (see parseAmount for the rules). */
export function parseNum(text: string): number | null {
  return parseAmount(text);
}

/** Runs a costing step and turns a CostingError into a message for the screen. */
export function tryCost<T>(run: () => T): { value: T | null; error: string | null } {
  try {
    return { value: run(), error: null };
  } catch (e) {
    if (e instanceof CostingError) return { value: null, error: e.message };
    throw e;
  }
}

export const inputClass =
  'w-full rounded-md border border-line bg-raised px-3 py-2 text-cream tabular-nums ' +
  'placeholder:text-muted/60 focus:border-brass focus:outline-none';

export function Field({
  label,
  hint,
  error,
  errorTestId,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  errorTestId?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted">{label}</span>
      {children}
      {hint && !error && <span className="text-xs text-muted/70">{hint}</span>}
      {error && (
        <span className="text-xs text-bad" data-testid={errorTestId}>
          {error}
        </span>
      )}
    </label>
  );
}

export function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-4 py-3">
      <div className="text-xs uppercase tracking-wider text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

export function StatusBadge({ status, testId }: { status: PriceCheck['status']; testId: string }) {
  if (!status) {
    return (
      <span className="text-sm text-muted" data-testid={testId}>
        Enter a sell price
      </span>
    );
  }
  const good = status === 'On target';
  return (
    <span
      data-testid={testId}
      className={
        'inline-flex rounded-full border px-3 py-1 text-sm font-medium ' +
        (good ? 'border-good/40 bg-good/15 text-good' : 'border-bad/40 bg-bad/15 text-bad')
      }
    >
      {status}
    </span>
  );
}

function ownerSummary(check: PriceCheck, sell: number | null, targetPct: number, itemName: string): string {
  const suggested = formatMoney(check.suggested);
  if (sell === null || check.pct === null) {
    return `Charge at least ${suggested} for ${itemName} to stay at ${targetPct}% cost or under.`;
  }
  const profit = formatMoney(sell - check.cost);
  if (check.status === 'On target') {
    return `At ${formatMoney(sell)}, ${itemName} runs ${formatPctVsTarget(check.pct, targetPct / 100)}, on target. You keep ${profit} per drink before labor.`;
  }
  const raise = formatMoney(check.suggested - sell);
  return `At ${formatMoney(sell)}, ${itemName} runs ${formatPctVsTarget(check.pct, targetPct / 100)}, over your ${targetPct}% target. Raising it to ${suggested} adds ${raise} per drink.`;
}

/**
 * The price panel every tab shares: target %, sell price, cost %,
 * on/over target, suggested price, and a plain-language owner summary.
 * `prefix` keeps test ids unique per tab ("" for pours, "cocktail-", "beer-").
 */
export function PricePanel({
  cost,
  itemName,
  targetPct,
  onTargetPct,
  sellPrice,
  onSellPrice,
  prefix = '',
  calculator,
}: {
  cost: number | null;
  itemName: string;
  targetPct: string;
  onTargetPct: (v: string) => void;
  sellPrice: string;
  onSellPrice: (v: string) => void;
  prefix?: string;
  /** Which calculator this panel belongs to, for analytics. */
  calculator: CalculatorName;
}) {
  const target = parseNum(targetPct);
  const sell = parseNum(sellPrice);
  const result =
    cost === null || target === null
      ? { value: null, error: target === null ? 'Enter a target cost %.' : null }
      : tryCost(() => priceCheck(cost, target / 100, sell ?? undefined));
  const check = result.value;

  return (
    <section className="rounded-xl border border-line bg-panel p-5">
      <h3 className="font-serif text-xl text-cream">Price it</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Target cost %" error={amountProblem(targetPct)}>
          <input
            className={inputClass}
            inputMode="decimal"
            value={targetPct}
            onChange={(e) => onTargetPct(e.target.value)}
            data-testid={`${prefix}target-pct-input`}
          />
        </Field>
        <Field label="Your sell price ($)" hint="Leave blank to just see the suggested price." error={amountProblem(sellPrice)}>
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="e.g. 12"
            value={sellPrice}
            onChange={(e) => onSellPrice(e.target.value)}
            data-testid={`${prefix}sell-price-input`}
          />
        </Field>
      </div>

      {result.error && <p className="mt-4 text-sm text-bad">{result.error}</p>}

      {check && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-line bg-raised px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-muted">Cost %</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid={`${prefix}actual-pct`}>
                {check.pct === null ? '—' : formatPctVsTarget(check.pct, (target ?? 0) / 100)}
              </div>
            </div>
            <div className="flex flex-col justify-center rounded-lg border border-line bg-raised px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-muted">Status</div>
              <div className="mt-1.5">
                <StatusBadge status={check.status} testId={`${prefix}target-status`} />
              </div>
            </div>
            <div className="rounded-lg border border-brass/50 bg-brass/10 px-4 py-3">
              <div className="text-xs uppercase tracking-wider text-brass">Suggested price</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-cream" data-testid={`${prefix}suggested-price`}>
                {formatMoney(check.suggested)}
              </div>
              <button
                type="button"
                className="-mx-2 mt-0.5 px-2 py-1 text-xs font-medium text-brass underline-offset-2 hover:underline"
                onClick={() => {
                  onSellPrice(check.suggested.toFixed(2));
                  track('suggested_price_used', {
                    calculator,
                    suggested_price: check.suggested,
                    target_pct: target ?? 0,
                  });
                }}
                data-testid={`${prefix}use-suggested-price`}
              >
                Use this price
              </button>
            </div>
          </div>
          <p className="mt-4 border-l-2 border-brass pl-3 text-sm leading-relaxed text-cream/90" data-testid={`${prefix}owner-summary`}>
            {ownerSummary(check, sell, target ?? 0, itemName)}
          </p>
        </>
      )}
    </section>
  );
}

/**
 * A number box that keeps exactly what you type and reports the number it reads.
 * Turning every keystroke straight into a number loses the "." in "27." and turns "27.75" into "2775".
 */
export function AmountInput({
  value,
  onValue,
  problemTestId,
  ...rest
}: {
  value: number | null;
  onValue: (n: number | null) => void;
  problemTestId?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  // When the number changes from outside (not from typing here), show the new number.
  if (value !== seen) {
    setSeen(value);
    if (parseAmount(draft) !== value) setDraft(value === null ? '' : String(value));
  }
  const problem = amountProblem(draft);
  return (
    <>
      <input
        {...rest}
        inputMode="decimal"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseAmount(e.target.value);
          setSeen(n);
          onValue(n);
        }}
      />
      {problem && (
        <span className="text-xs text-bad" data-testid={problemTestId}>
          {problem}
        </span>
      )}
    </>
  );
}

