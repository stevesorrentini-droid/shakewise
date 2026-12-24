'use client';

import PrepLabels from './PrepLabels';
import { useState } from 'react';
import type { BatchCard } from '@/lib/batch-sheet';
import { startCheckout } from '@/lib/checkout';
import { billingTurnedOn, proFreeText, upgradeLabel } from '@/lib/billing';
import SignInForm from './SignInForm';
import { usePlanInfo } from './usePlan';
import { track } from '@/lib/analytics';
import { batchCosts, isBatch, linkedRow } from '@/lib/batches';
import {
  CONTAINERS,
  DILUTIONS,
  bottlesText,
  formatMl,
  formatOz,
  leaveOutReason,
  MAX_DILUTION_PCT,
  MAX_PLANS,
  ML_PER_GALLON,
  ML_PER_QUART,
  newPlan,
  planBatch,
  planSummary,
  defaultLeaveOut,
  type BatchPlan,
  type BatchResult,
} from '@/lib/batch-plan';
import { newId, type SavedCocktail } from '@/lib/cocktails';
import { formatMoney, ozToMl } from '@/lib/costing';
import { parseAmount } from '@/lib/parse';
import { inputClass } from './ui';
import { useAuth } from './AuthProvider';
import { useCocktailStore } from './useCocktailStore';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';

const field = inputClass.replace('w-full ', '');

const chip = (on: boolean) =>
  'rounded-full border px-3 py-1.5 text-sm ' + (on ? 'border-brass bg-brass text-ink' : 'border-line text-cream hover:border-brass');

const OTHER_UNITS = { ml: 1, L: 1000, oz: ozToMl(1), qt: ML_PER_QUART, gal: ML_PER_GALLON } as const;
type OtherUnit = keyof typeof OTHER_UNITS;

/**
 * Batches: a cocktail scaled up for service. Pick a container (or a number of drinks) and how much
 * water to add, and every amount is worked out: what goes in, how many bottles that is, what it
 * costs, and what to pour per drink. Saved with the cocktail, so it follows the price list.
 */
export default function BatchesView({ openPlan }: { openPlan?: string }) {
  const store = useCocktailStore();
  const { session } = useAuth();
  const priceList = usePriceList();
  // Staff can try a batch another way (a bigger container for an event) without saving it:
  // their changes stay on this screen. Owners and Managers save as always.
  const canEdit = useCanEdit();
  const [tryOut, setTryOut] = useState<Record<string, BatchPlan>>({});
  const cocktails = store.cocktails.filter((c) => !isBatch(c));
  const plans = cocktails.flatMap((c) => (c.batchPlans ?? []).map((plan) => ({ cocktail: c, plan: tryOut[plan.id] ?? plan })));
  const [selectedId, setSelectedId] = useState<string | undefined>(openPlan);
  const current = plans.find((p) => p.plan.id === selectedId) ?? plans[0];

  function saveCocktail(next: SavedCocktail) {
    store.commit(
      store.cocktails.map((c) => (c.id === next.id ? next : c)),
      { saved: next.id },
    );
  }

  function updatePlan(cocktail: SavedCocktail, plan: BatchPlan) {
    if (!canEdit) {
      setTryOut((t) => ({ ...t, [plan.id]: plan }));
      return;
    }
    saveCocktail({ ...cocktail, batchPlans: (cocktail.batchPlans ?? []).map((p) => (p.id === plan.id ? plan : p)) });
  }

  function addPlan(cocktailId: string) {
    const cocktail = cocktails.find((c) => c.id === cocktailId);
    if (!cocktail || (cocktail.batchPlans?.length ?? 0) >= MAX_PLANS) return;
    const plan = newPlan(newId(), defaultLeaveOut(cocktail.rows));
    saveCocktail({ ...cocktail, batchPlans: [...(cocktail.batchPlans ?? []), plan] });
    setSelectedId(plan.id);
    track('batch_created', { from: 'batches_tab', signed_in: Boolean(session) });
  }

  function deletePlan(cocktail: SavedCocktail, planId: string) {
    saveCocktail({ ...cocktail, batchPlans: (cocktail.batchPlans ?? []).filter((p) => p.id !== planId) });
    setSelectedId(undefined);
    track('batch_deleted', {});
  }

  const picker = (
    <select
      className="w-full min-w-0 rounded-md border border-brass/60 bg-panel px-3 py-2.5 text-sm font-medium text-brass focus:border-brass focus:outline-none"
      value=""
      onChange={(e) => e.target.value && addPlan(e.target.value)}
      aria-label="Batch a cocktail"
      data-testid="batch-new"
    >
      <option value="">+ Batch a cocktail</option>
      {cocktails.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name.trim() || 'Untitled'}
        </option>
      ))}
    </select>
  );

  if (store.status === 'loading') return <p className="text-sm text-muted">Loading your cocktails…</p>;

  if (!current) {
    return (
      <div className="flex max-w-2xl flex-col gap-4 rounded-xl border border-line bg-panel p-5" data-testid="batches-empty">
        <p className="font-serif text-2xl text-cream">Batch a cocktail</p>
        <p className="text-sm text-muted">
          Pick one of your cocktails and the bottle or container you&apos;re filling. Shakewise scales every ingredient, adds water
          for dilution if you want it, and tells you how many drinks it makes, what it costs, and what to pour per drink.
        </p>
        {canEdit ? (
          <>
            {picker}
            <p className="text-xs text-muted">Or open a cocktail on the Cocktails tab and press Batch.</p>
          </>
        ) : (
          <p className="text-xs text-muted" data-testid="batches-staff-empty">
            No batches yet. A manager sets them up from a cocktail.
          </p>
        )}
      </div>
    );
  }

  const byId = new Map(priceList.items.map((i) => [i.id, i]));
  const houseMade = batchCosts(store.cocktails, byId);
  const priced = (c: SavedCocktail) => c.rows.map((r) => linkedRow(r, byId, houseMade));
  const rows = priced(current.cocktail);

  /** The team's batch sheets: this one, or every batch that makes at least a drink. */
  async function cards(which: 'one' | 'all'): Promise<BatchCard[]> {
    const { batchCard } = await import('@/lib/batch-sheet');
    const chosen = which === 'one' ? [current] : plans;
    return chosen
      .map(({ cocktail, plan }) => ({ cocktail, plan, result: planBatch(priced(cocktail), plan) }))
      .filter(({ result }) => !result.empty && result.drinks >= 1)
      .map(({ cocktail, plan, result }) => batchCard(cocktail, plan, result));
  }

  const labelNames = [...new Set([...plans.map((p) => `${p.cocktail.name.trim()} batch`), ...store.cocktails.filter(isBatch).map((c) => c.name.trim())])]
    .filter((n) => n && n !== 'batch')
    .sort((a, b) => a.localeCompare(b));

  return (
    <div className="flex flex-col gap-6">
    <div className="grid gap-6 md:grid-cols-[240px_1fr]" data-testid="batches-view">
      <aside className="flex flex-col gap-2">
        {canEdit ? (
          picker
        ) : (
          <p className="px-1 text-xs text-muted" data-testid="batches-staff-note">
            Try a batch another way here. Changes aren&apos;t saved: a manager sets the saved batches.
          </p>
        )}
        <ul className="flex flex-col gap-1">
          {plans.map(({ cocktail, plan }) => (
            <li key={plan.id}>
              <button
                type="button"
                onClick={() => setSelectedId(plan.id)}
                data-testid="batch-item"
                className={
                  'w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ' +
                  (plan.id === current.plan.id ? 'border-brass bg-brass/10' : 'border-transparent hover:border-line hover:bg-panel')
                }
              >
                <span className="block text-cream">{cocktail.name.trim() || 'Untitled'}</span>
                <span className="block text-xs text-muted">{planSummary(plan)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <PlanEditor
        key={current.plan.id}
        cocktail={current.cocktail}
        rows={rows}
        plan={current.plan}
        onChange={(p) => updatePlan(current.cocktail, p)}
        onDelete={canEdit ? () => deletePlan(current.cocktail, current.plan.id) : undefined}
        sheet={<BatchSheetButtons count={plans.length} cards={cards} />}
      />
    </div>
    <PrepLabels names={labelNames} />
    </div>
  );
}

function PlanEditor({
  cocktail,
  rows,
  plan,
  onChange,
  onDelete,
  sheet,
}: {
  cocktail: SavedCocktail;
  rows: SavedCocktail['rows'];
  plan: BatchPlan;
  onChange: (p: BatchPlan) => void;
  /** Left out for Staff: they can't delete a saved batch. */
  onDelete?: () => void;
  sheet: React.ReactNode;
}) {
  const known = CONTAINERS.some((c) => Math.abs(c.ml - plan.containerMl) < 0.5);
  const [otherOpen, setOtherOpen] = useState(!known);
  const [otherText, setOtherText] = useState(known ? '' : String(Math.round(plan.containerMl)));
  const [otherUnit, setOtherUnit] = useState<OtherUnit>('ml');
  const [drinksText, setDrinksText] = useState(String(plan.drinks));
  const presetDilution = DILUTIONS.some((d) => d.pct === plan.dilutionPct);
  const [dilutionText, setDilutionText] = useState(presetDilution ? '' : String(plan.dilutionPct));
  const result = planBatch(rows, plan);
  const leftOut = new Set(plan.leaveOut);

  function setOther(text: string, unit: OtherUnit) {
    setOtherText(text);
    setOtherUnit(unit);
    const n = parseAmount(text);
    if (n !== null && n > 0) onChange({ ...plan, target: 'container', containerMl: n * OTHER_UNITS[unit] });
  }

  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="batch-editor">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-brass">Batch</p>
          <h3 className="font-serif text-3xl text-cream" data-testid="batch-name">
            {cocktail.name.trim() || 'Untitled'}
          </h3>
        </div>
        {onDelete && (
          <button type="button" onClick={onDelete} className="rounded-md border border-line px-3 py-2 text-sm text-muted hover:text-bad" data-testid="batch-delete">
            Delete batch
          </button>
        )}
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Batch for">
          <span className="mr-1 text-sm text-muted">Batch for</span>
          <button type="button" aria-pressed={plan.target === 'container'} className={chip(plan.target === 'container')} onClick={() => onChange({ ...plan, target: 'container' })} data-testid="batch-target-container">
            A bottle or container
          </button>
          <button type="button" aria-pressed={plan.target === 'drinks'} className={chip(plan.target === 'drinks')} onClick={() => onChange({ ...plan, target: 'drinks' })} data-testid="batch-target-drinks">
            A number of drinks
          </button>
        </div>
        {plan.target === 'container' ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Container size">
            {CONTAINERS.map((c) => {
              const on = !otherOpen && Math.abs(c.ml - plan.containerMl) < 0.5;
              return (
                <button
                  key={c.label}
                  type="button"
                  aria-pressed={on}
                  className={chip(on)}
                  onClick={() => {
                    setOtherOpen(false);
                    onChange({ ...plan, containerMl: c.ml });
                  }}
                  data-testid="batch-container"
                >
                  {c.label}
                </button>
              );
            })}
            <button type="button" aria-pressed={otherOpen} className={chip(otherOpen)} onClick={() => setOtherOpen(true)} data-testid="batch-container-other">
              Other size
            </button>
            {otherOpen && (
              <span className="flex items-center gap-1.5">
                <input
                  className={field + ' w-24'}
                  inputMode="decimal"
                  placeholder="2"
                  value={otherText}
                  onChange={(e) => setOther(e.target.value, otherUnit)}
                  aria-label="Container size"
                  data-testid="batch-other-amount"
                />
                <select className={field + ' w-20'} value={otherUnit} onChange={(e) => setOther(otherText, e.target.value as OtherUnit)} aria-label="Container size unit" data-testid="batch-other-unit">
                  {(Object.keys(OTHER_UNITS) as OtherUnit[]).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </span>
            )}
          </div>
        ) : (
          <label className="flex items-center gap-2 text-sm text-muted">
            <input
              className={field + ' w-24'}
              inputMode="numeric"
              value={drinksText}
              onChange={(e) => {
                setDrinksText(e.target.value);
                const n = parseAmount(e.target.value);
                if (n !== null && n >= 1 && n <= 5000) onChange({ ...plan, drinks: Math.round(n) });
              }}
              aria-label="Number of drinks"
              data-testid="batch-drinks"
            />
            drinks
          </label>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Dilution">
          <span className="mr-1 text-sm text-muted">Water for dilution</span>
          {DILUTIONS.map((d) => {
            const on = dilutionText === '' && plan.dilutionPct === d.pct;
            return (
              <button
                key={d.label}
                type="button"
                aria-pressed={on}
                className={chip(on)}
                onClick={() => {
                  setDilutionText('');
                  onChange({ ...plan, dilutionPct: d.pct });
                }}
                data-testid="batch-dilution"
              >
                {d.label}
              </button>
            );
          })}
          <span className="flex items-center gap-1 text-sm text-muted">
            <input
              className={field + ' w-16'}
              inputMode="decimal"
              placeholder="Other"
              value={dilutionText}
              onChange={(e) => {
                setDilutionText(e.target.value);
                const n = parseAmount(e.target.value.replace('%', ''));
                if (n !== null && n >= 0 && n <= MAX_DILUTION_PCT) onChange({ ...plan, dilutionPct: n });
              }}
              aria-label="Dilution percent"
              data-testid="batch-dilution-other"
            />
            %
          </span>
        </div>
        <p className="text-xs text-muted" data-testid="batch-dilution-hint">
          {DILUTIONS.find((d) => d.pct === plan.dilutionPct && dilutionText === '')?.hint ??
            `Water is ${plan.dilutionPct}% of the drink. Most bars use about 18–20% for stirred drinks and up to 25% for shaken ones.`}
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-sm text-muted">In the batch</p>
        <ul className="flex flex-col gap-1.5">
          {rows
            .filter((r) => r.name.trim())
            .map((r) => {
              const reason = leaveOutReason(r);
              const inBatch = !leftOut.has(r.id) && r.unit !== 'each';
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                  <label className="flex min-h-6 items-center gap-2 text-cream">
                    <input
                      type="checkbox"
                      checked={inBatch}
                      disabled={r.unit === 'each'}
                      onChange={(e) =>
                        onChange({ ...plan, leaveOut: e.target.checked ? plan.leaveOut.filter((x) => x !== r.id) : [...plan.leaveOut, r.id] })
                      }
                      className="h-4 w-4 accent-[#c2a061]"
                      data-testid="batch-include"
                    />
                    {r.name.trim()}
                    <span className="text-muted">
                      {r.quantity} {r.unit}
                    </span>
                  </label>
                  {!inBatch && <span className="text-xs text-muted">{reason ?? 'Added at service'}</span>}
                </li>
              );
            })}
        </ul>
      </section>

      <BatchSheet result={result} plan={plan} />
      {!result.empty && result.drinks >= 1 && sheet}
    </div>
  );
}

/** Batch sheet (PDF) for the team: amounts and steps, no costs. Pro, like spec sheets. */
function BatchSheetButtons({ count, cards }: { count: number; cards: (which: 'one' | 'all') => Promise<BatchCard[]> }) {
  const { enabled, session } = useAuth();
  const { plan, trial } = usePlanInfo();
  const [busy, setBusy] = useState<'one' | 'all' | 'upgrade' | null>(null);
  const [note, setNote] = useState<{ kind: 'locked' | 'error'; text: string } | null>(null);
  if (!enabled) return null;

  async function download(which: 'one' | 'all') {
    if (!session) {
      track('batch_sheet_locked', { reason: 'signed_out' });
      setNote({ kind: 'locked', text: `Sign in to download batch sheets. They are part of Shakewise Pro, ${proFreeText(billingTurnedOn())}.` });
      return;
    }
    if (plan === 'free') {
      track('batch_sheet_locked', { reason: 'not_pro' });
      setNote({ kind: 'locked', text: 'Printable batch sheets are part of Shakewise Pro.' });
      return;
    }
    if (plan === 'loading') return;
    setBusy(which);
    setNote(null);
    try {
      const list = await cards(which);
      const sheet = await import('@/lib/batch-sheet');
      const { download: save } = await import('@/lib/export-files');
      save(new Blob([sheet.batchSheetPdfBytes(list)], { type: 'application/pdf' }), `${sheet.batchFileName(list)}.pdf`);
      track('batch_sheet_downloaded', { batches: list.length });
    } catch (e) {
      console.error('Batch sheet failed', e);
      setNote({ kind: 'error', text: "The batch sheet couldn't be made. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function upgrade() {
    if (!session) return;
    setBusy('upgrade');
    try {
      await startCheckout(session.access_token, 'batch_sheets');
    } catch (e) {
      setNote({ kind: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
      setBusy(null);
    }
  }

  const button = 'rounded-md border border-brass px-3 py-2 text-sm text-brass hover:bg-brass/10 disabled:opacity-50';
  return (
    <div className="flex flex-col gap-2" data-testid="batch-sheet-buttons">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">
          Batch sheet for your team (PDF)<span className="ml-1.5 text-[10px] uppercase tracking-wider text-brass">Pro</span>
        </span>
        <button type="button" className={button} disabled={busy !== null} onClick={() => void download('one')} data-testid="batch-sheet-one">
          {busy === 'one' ? 'Making…' : 'This batch'}
        </button>
        {count > 1 && (
          <button type="button" className={button} disabled={busy !== null} onClick={() => void download('all')} data-testid="batch-sheet-all">
            {busy === 'all' ? 'Making…' : `All ${count} batches`}
          </button>
        )}
      </div>
      <p className="text-xs text-muted">Every amount in ml and oz, the steps to make it and how to pour it. No costs on it.</p>
      {note?.kind === 'locked' && !session && (
        <SignInForm from="batch_sheet" testIdPrefix="batch-sheet-sign-in" autoFocus intro={<>{note.text} No password: we email you a link and a code.</>} />
      )}
      {note && !(note.kind === 'locked' && !session) && (
        <div className="flex flex-wrap items-center gap-2">
          <p className={'text-sm ' + (note.kind === 'error' ? 'text-bad' : 'text-muted')} data-testid="batch-sheet-note">
            {note.text}
          </p>
          {note.kind === 'locked' && session && (
            <button type="button" onClick={() => void upgrade()} disabled={busy !== null} className="rounded-md bg-brass px-3 py-1.5 text-sm font-medium text-ink" data-testid="batch-sheet-upgrade">
              {busy === 'upgrade' ? 'Opening checkout…' : upgradeLabel(trial)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Whole drinks, with the exact figure when it's not close to a whole one. 10.97 is 11: the last pour is only a splash short. */
function drinksText(n: number): string {
  const whole = Math.floor(n + 0.05);
  const word = `${whole} drink${whole === 1 ? '' : 's'}`;
  return Math.abs(n - whole) >= 0.1 ? `${word} (${n.toFixed(1)})` : word;
}

function BatchSheet({ result, plan }: { result: BatchResult; plan: BatchPlan }) {
  if (result.empty) {
    return (
      <p className="rounded-xl border border-line p-4 text-sm text-muted" data-testid="batch-empty">
        Nothing to batch yet: tick at least one ingredient with an amount.
      </p>
    );
  }
  if (result.drinks < 1) {
    return (
      <p className="rounded-xl border border-warn/40 p-4 text-sm text-warn" data-testid="batch-too-small">
        That container holds less than one drink ({formatOz(result.pourMl)} per pour). Pick a bigger one.
      </p>
    );
  }
  const perDrink = result.batchCost !== null ? result.batchCost / result.drinks : null;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-brass/60 bg-panel p-4" data-testid="batch-sheet">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-serif text-2xl text-cream" data-testid="batch-makes">
          Makes {drinksText(result.drinks)}
        </p>
        <p className="text-sm text-muted" data-testid="batch-total">
          {formatMl(result.totalMl)} · {formatOz(result.totalMl)} in all
        </p>
      </div>

      {/* One line per ingredient, the batch amount on the right: fits a phone without scrolling sideways. */}
      <ul className="flex flex-col">
        {result.lines.map((l) => (
          <li key={l.rowId} className="flex items-start justify-between gap-3 border-t border-line py-2.5 text-sm" data-testid="batch-line">
            <div className="min-w-0">
              <p className="text-cream">{l.name}</p>
              <p className="text-xs text-muted">
                {l.perDrink} per drink
                {l.bottles !== null && l.bottleLabel !== null && (
                  <span data-testid="batch-line-bottles"> · {bottlesText(l.bottles, l.bottleLabel)}</span>
                )}
              </p>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-base text-cream" data-testid="batch-line-amount">
                {formatMl(l.batchMl)}
              </p>
              <p className="text-xs text-muted">
                {formatOz(l.batchMl)}
                {l.cost !== null && <> · {formatMoney(l.cost)}</>}
              </p>
            </div>
          </li>
        ))}
        {result.waterMl > 0 && (
          <li className="flex items-start justify-between gap-3 border-t border-line py-2.5 text-sm" data-testid="batch-water">
            <div className="min-w-0">
              <p className="text-cream">Water (filtered)</p>
              <p className="text-xs text-muted">
                {plan.dilutionPct}% dilution · {Math.round(result.waterMl / result.drinks)} ml per drink
              </p>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className="text-base text-cream" data-testid="batch-water-amount">
                {formatMl(result.waterMl)}
              </p>
              <p className="text-xs text-muted">{formatOz(result.waterMl)}</p>
            </div>
          </li>
        )}
      </ul>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <p className="text-xs text-muted">Pour per drink</p>
          <p className="text-lg text-cream" data-testid="batch-pour">
            {formatOz(result.pourMl)} <span className="text-sm text-muted">({Math.round(result.pourMl)} ml)</span>
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">Batch cost</p>
          <p className="text-lg text-cream" data-testid="batch-cost">
            {result.batchCost !== null ? formatMoney(result.batchCost) : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">Batch cost per drink</p>
          <p className="text-lg text-cream" data-testid="batch-cost-per-drink">
            {perDrink !== null ? formatMoney(perDrink) : '—'}
          </p>
        </div>
      </div>
      {result.batchCost === null && <p className="text-xs text-warn">Add a price to every ingredient on the Cocktails tab to see the cost.</p>}

      {result.atService.length > 0 && (
        <div className="text-sm" data-testid="batch-at-service">
          <p className="text-muted">Add per drink when you serve it:</p>
          <p className="text-cream">{result.atService.map((a) => `${a.quantity} ${a.unit === 'each' ? '' : `${a.unit} `}${a.name}`.replace(/\s+/g, ' ').trim()).join(' · ')}</p>
        </div>
      )}
      {plan.dilutionPct === 0 && (
        <p className="text-xs text-muted">No water added: stir or shake each pour over ice as usual.</p>
      )}
    </section>
  );
}
