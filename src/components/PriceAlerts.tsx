'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { startCheckout } from '@/lib/checkout';
import { announceCocktailsChanged, saveAccountCocktails, type SavedCocktail } from '@/lib/cocktails';
import { getSupabase } from '@/lib/supabase';
import { formatMoney, formatPctVsTarget, formatTarget } from '@/lib/costing';
import type { PriceAlert, PriceAlertReport } from '@/lib/price-alerts';
import { useAuth } from './AuthProvider';
import { usePlanInfo } from './usePlan';
import { upgradeLabel } from '@/lib/billing';
import { usePriceList } from './usePriceList';
import { useVenue } from './VenueProvider';

/** "Buffalo Trace", "Buffalo Trace and Campari", "Buffalo Trace, Campari and 2 more". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/**
 * After an invoice or import: which drinks the new costs pushed over target, and a one-tap
 * price that fixes each. Pro: on the free plan (billing on) it says how many, and offers the upgrade.
 * With `sample`, it shows the sample bar's drinks to anyone, and a fix is shown but never saved.
 */
export default function PriceAlerts({
  report,
  cocktails,
  testId,
  sample = false,
}: {
  report: PriceAlertReport;
  cocktails: SavedCocktail[];
  testId: string;
  sample?: boolean;
}) {
  const { session } = useAuth();
  const { plan, trial } = usePlanInfo();
  const priceList = usePriceList();
  const venueId = useVenue().venue?.id ?? null;
  const [fixed, setFixed] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [upgrading, setUpgrading] = useState(false);
  const tracked = useRef(false);
  useEffect(() => {
    if (sample || tracked.current || report.rises.length === 0 || plan === 'loading') return;
    tracked.current = true;
    track('price_alerts_shown', { rises: report.rises.length, over: report.overTarget.length, locked: plan === 'free' });
  }, [report, plan, sample]);

  if (report.rises.length === 0) return null;
  const over = report.overTarget.length;
  const drinks = (n: number) => `${n} drink${n === 1 ? '' : 's'}`;

  if (plan === 'free' && !sample) {
    if (over === 0) return null;
    return (
      <div className="flex w-full flex-col items-start gap-2 rounded-xl border border-brass/40 p-4" data-testid={`${testId}-locked`}>
        <p className="text-cream">
          These price rises pushed {drinks(over)} over your target cost.
        </p>
        <p className="text-sm text-muted">Shakewise Pro shows which ones, and the menu price that fixes each in one tap.</p>
        <button
          type="button"
          disabled={upgrading || !session}
          onClick={async () => {
            if (!session) return;
            setUpgrading(true);
            try {
              await startCheckout(session.access_token, 'price_alerts');
            } catch {
              setUpgrading(false);
            }
          }}
          className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-60"
          data-testid={`${testId}-upgrade`}
        >
          {upgrading ? 'Opening checkout…' : upgradeLabel(trial)}
        </button>
      </div>
    );
  }

  async function fix(alert: PriceAlert) {
    const line = alert.after;
    const price = line.suggested;
    if (price === null) return;
    setErrors((e) => ({ ...e, [line.key]: '' }));
    if (sample) {
      setFixed((f) => ({ ...f, [line.key]: price }));
      return;
    }
    try {
      if (line.source === 'cocktail') {
        const cocktail = cocktails.find((c) => c.id === line.id);
        const db = getSupabase();
        if (!cocktail || !db || !venueId) throw new Error('Set this price on Menu check-up.');
        await saveAccountCocktails(db, [{ ...cocktail, sellPrice: String(price) }], venueId);
        // The Cocktails and Menu tabs load it again, so an open tab can't save the old price back.
        announceCocktailsChanged();
      } else {
        const item = priceList.items.find((i) => i.id === line.id);
        if (!item) throw new Error('That bottle was removed. Set its price on Menu check-up.');
        await priceList.save({ ...item, menu_price: price });
      }
      setFixed((f) => ({ ...f, [line.key]: price }));
      track('price_alert_fixed', { source: line.source });
    } catch (e) {
      setErrors((x) => ({ ...x, [line.key]: e instanceof Error ? e.message : 'Could not save. Try again.' }));
    }
  }

  const rises = report.rises.map((r) => r.name);
  return (
    <div className="flex w-full flex-col gap-3 rounded-xl border border-line p-4" data-testid={testId}>
      <p className="text-sm text-muted" data-testid={`${testId}-rises`}>
        Cost went up on {listNames(rises)}.
      </p>
      {over === 0 ? (
        <p className="text-cream" data-testid={`${testId}-all-good`}>
          Every drink using {rises.length === 1 ? 'it' : 'them'} is still on target.
        </p>
      ) : (
        <>
          <p className="font-medium text-cream" data-testid={`${testId}-headline`}>
            {drinks(over)} now over target
          </p>
          <ul className="flex flex-col gap-2">
            {report.overTarget.map((a) => {
              const line = a.after;
              const done = fixed[line.key];
              return (
                <li key={line.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2" data-testid={`${testId}-line`}>
                  <div className="min-w-0">
                    <p className="text-cream" data-testid={`${testId}-name`}>
                      {line.name}
                    </p>
                    <p className="text-xs text-muted" data-testid={`${testId}-detail`}>
                      {a.before.pct !== null && a.newlyOver ? `${formatPctVsTarget(a.before.pct, line.target)} → ` : ''}
                      <span className="text-bad">{formatPctVsTarget(line.pct as number, line.target)}</span> at {formatMoney(line.menuPrice as number)}
                      {' · '}target {formatTarget(line.target)}
                      {line.source === 'cocktail' ? ` · ${listNames(a.causes)}` : ''}
                    </p>
                    {errors[line.key] && (
                      <p className="text-xs text-bad" data-testid={`${testId}-error`}>
                        {errors[line.key]}
                      </p>
                    )}
                  </div>
                  {done !== undefined ? (
                    <span className="text-sm text-good" data-testid={`${testId}-fixed`}>
                      Now {formatMoney(done)} ✓
                    </span>
                  ) : line.suggested !== null ? (
                    <button
                      type="button"
                      onClick={() => void fix(a)}
                      className="rounded-md bg-brass px-3 py-1.5 text-sm font-medium text-ink"
                      data-testid={`${testId}-fix`}
                    >
                      Charge {formatMoney(line.suggested)}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {(report.stillOnTarget > 0 && over > 0) || report.noMenuPrice > 0 ? (
        <p className="text-xs text-muted" data-testid={`${testId}-others`}>
          {[
            report.stillOnTarget > 0 && over > 0 ? `${drinks(report.stillOnTarget)} cost more but ${report.stillOnTarget === 1 ? 'is' : 'are'} still on target.` : '',
            report.noMenuPrice > 0 ? `${drinks(report.noMenuPrice)} cost more but ${report.noMenuPrice === 1 ? 'has' : 'have'} no menu price yet: add ${report.noMenuPrice === 1 ? 'it' : 'them'} on Menu check-up.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      ) : null}
    </div>
  );
}
