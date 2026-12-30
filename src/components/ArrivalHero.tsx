'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { DISMISSED_KEY } from '@/lib/arrival';
import { costPerOz, formatMoney, formatTarget, isValidTarget, ozToMl, pourCost, suggestedPrice } from '@/lib/costing';
import { parseAmount } from '@/lib/parse';
import { PRO_PRICE } from '@/lib/billing';
import { accountsConfigured } from '@/lib/supabase';
import { UsageLine } from './Proof';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';

/** Asks the calculator to open Inventory at the voice count (see Calculator). */
export const OPEN_VOICE_EVENT = 'shakewise:open-voice';

function leave() {
  document.documentElement.setAttribute('data-arrival', 'seen');
  try {
    sessionStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Storage blocked: it shows again on the next visit, which is fine.
  }
}

const SIZES = [
  { ml: 750, label: '750 ml' },
  { ml: 1000, label: '1 L' },
  { ml: 1750, label: '1.75 L' },
  { ml: 375, label: '375 ml' },
];

/** The 10-second answer the posts promise: one bottle in, the cost of a pour and the price to charge out. */
export function quickPour(price: string, sizeMl: number, pour: string, target: string) {
  const p = parseAmount(price);
  const oz = parseAmount(pour);
  const t = parseAmount(target);
  if (p === null || oz === null || t === null || p <= 0 || oz <= 0 || ozToMl(oz) > sizeMl) return null;
  const fraction = t / 100;
  if (!isValidTarget(fraction)) return null;
  const cost = pourCost(costPerOz(p, sizeMl), oz);
  return { cost, perOz: costPerOz(p, sizeMl), charge: suggestedPrice(cost, fraction), target: fraction };
}

const field = 'w-full rounded-lg border border-line bg-raised px-3 py-3 text-lg text-cream';

/**
 * The first screen for visitors from Instagram. The posts say "your pour cost in 10 seconds, no login",
 * so the screen does exactly that: a bottle's price in, the pour cost and the price to charge out,
 * then a free account to keep the bar's prices. The full calculator and the voice count are one tap away.
 * Hidden by CSS unless <html data-arrival="instagram"> (set before the first paint).
 */
export default function ArrivalHero() {
  const { session } = useAuth();
  const [price, setPrice] = useState('28');
  const [sizeMl, setSizeMl] = useState(750);
  const [pour, setPour] = useState('1.5');
  const [target, setTarget] = useState('20');
  const [saving, setSaving] = useState(false);
  const edited = useRef(false);

  useEffect(() => {
    if (document.documentElement.getAttribute('data-arrival') === 'instagram') track('arrival_hero_shown', { from: 'instagram' });
  }, []);

  // Signed in (back from the emailed code or a link): the opening screen has done its job.
  useEffect(() => {
    if (session) leave();
  }, [session]);

  function edit(set: (v: string) => void) {
    return (value: string) => {
      set(value);
      if (!edited.current) {
        edited.current = true;
        track('arrival_costed', { from: 'instagram' });
      }
    };
  }

  const result = quickPour(price, sizeMl, pour, target);

  return (
    <section className="arrival-hero min-h-[78svh] flex-col items-stretch justify-center gap-6 sm:max-w-xl" data-testid="arrival-hero">
      <span className="text-xs uppercase tracking-[0.3em] text-brass">Shakewise · free pour cost calculator for bars and restaurants</span>
      {/* Not an h1: the page's one h1 is the same line in the regular header (this screen replaces it). */}
      <p className="font-serif text-5xl leading-[1.05] text-cream sm:text-6xl">What does your pour really cost?</p>

      <div className="grid grid-cols-2 gap-3" data-testid="arrival-calc">
        <label className="flex flex-col gap-1 text-sm text-muted">
          You pay for the bottle ($)
          <input inputMode="decimal" value={price} onChange={(e) => edit(setPrice)(e.target.value)} className={field} data-testid="arrival-price" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Bottle size
          <select
            value={sizeMl}
            onChange={(e) => edit((v) => setSizeMl(Number(v)))(e.target.value)}
            className={field}
            data-testid="arrival-size"
          >
            {SIZES.map((s) => (
              <option key={s.ml} value={s.ml}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Pour (oz)
          <input inputMode="decimal" value={pour} onChange={(e) => edit(setPour)(e.target.value)} className={field} data-testid="arrival-pour" />
        </label>
        <label className="flex flex-col gap-1 text-sm text-muted">
          Target cost (%)
          <input inputMode="decimal" value={target} onChange={(e) => edit(setTarget)(e.target.value)} className={field} data-testid="arrival-target" />
        </label>
      </div>

      <div className="rounded-2xl border border-brass/70 bg-panel p-5" aria-live="polite" data-testid="arrival-result">
        {result ? (
          <>
            <p className="text-sm text-muted">
              This pour costs you <b className="text-cream" data-testid="arrival-cost">{formatMoney(result.cost)}</b> ({formatMoney(result.perOz)} an ounce).
            </p>
            <p className="mt-2 text-xs uppercase tracking-[0.2em] text-brass">Charge at least</p>
            <p className="text-5xl font-semibold text-cream" data-testid="arrival-charge">
              {formatMoney(result.charge)}
            </p>
            <p className="mt-1 text-sm text-muted">to stay at {formatTarget(result.target)} cost.</p>
          </>
        ) : (
          <p className="text-sm text-muted">Enter the bottle price, a pour that fits the bottle, and a target between 1 and 99%.</p>
        )}
      </div>

      <UsageLine />

      {accountsConfigured && (
        <div className="flex flex-col gap-3" data-testid="arrival-save">
          {!saving ? (
            <button
              type="button"
              onClick={() => {
                setSaving(true);
                track('sign_in_opened', { from: 'arrival' });
              }}
              className="rounded-full bg-brass px-8 py-4 text-lg font-medium text-ink"
              data-testid="arrival-save-open"
            >
              Save your bar&apos;s prices, free →
            </button>
          ) : (
            <SignInForm
              from="arrival"
              testIdPrefix="arrival"
              autoFocus
              intro={<>A free account keeps your price list on every shift and every phone. No password: we email you a code.</>}
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-3 text-sm">
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_skip', { from: 'instagram' });
            window.scrollTo({ top: 0 });
          }}
          className="rounded-full border border-brass px-5 py-2.5 font-medium text-brass hover:bg-brass/10"
          data-testid="arrival-skip"
        >
          Cost cocktails, wine and beer
        </button>
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_try', { from: 'instagram' });
            window.dispatchEvent(new Event(OPEN_VOICE_EVENT));
          }}
          className="rounded-full border border-brass px-5 py-2.5 font-medium text-brass hover:bg-brass/10"
          data-testid="arrival-try"
        >
          Count your bar by voice
        </button>
        <a
          href="#pricing"
          onClick={() => track('hero_cta_clicked', { cta: 'see_pro', place: 'instagram' })}
          className="rounded-full border border-line px-5 py-2.5 font-medium text-cream hover:border-brass"
          data-testid="arrival-see-pro"
        >
          See Pro, {PRO_PRICE}/month
        </a>
      </div>
    </section>
  );
}
