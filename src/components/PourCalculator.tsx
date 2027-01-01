'use client';

import { useId, useState } from 'react';
import {
  DEFAULT_TARGETS,
  costPerOz,
  formatMoney,
  mlToOz,
  pourCost,
  poursPerContainer,
} from '@/lib/costing';
import { track, type CalculatorName } from '@/lib/analytics';
import {
  DEFAULT_POUR_OZ,
  bottlesIn,
  groupByType,
  searchBottles,
  typesOf,
  type BottleCategory,
  type SampleBottle,
} from '@/lib/sample-bottles';
import type { PriceItem } from '@/lib/price-list';
import { Field, PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';
import { amountProblem } from '@/lib/parse';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';

/** A bottle on screen: an example, or one from the venue's saved price list (savedId set). */
type Bottle = SampleBottle & { savedId?: string };

function fromSaved(item: PriceItem): Bottle {
  return {
    id: `mine-${item.id}`,
    savedId: item.id,
    name: item.name,
    type: item.type || 'Other',
    // Only called for spirits, wine and sake (beer has its own tab).
    category: item.category as BottleCategory,
    sizeMl: item.size_ml,
    cost: item.cost,
  };
}

const SIZES_ML = [300, 375, 720, 750, 1000, 1500, 1750, 1800];

const COPY: Record<BottleCategory, { calculator: CalculatorName; search: string; empty: string }> = {
  spirit: { calculator: 'spirits', search: 'Search spirits (e.g. tequila)', empty: 'No spirits match.' },
  wine: { calculator: 'wine', search: 'Search wines (e.g. rosé)', empty: 'No wines match.' },
  sake: { calculator: 'sake', search: 'Search sake (e.g. nigori)', empty: 'No sake matches.' },
};

function sizeLabel(ml: number): string {
  return ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`;
}

/** Cost of a pour from a bottle, for one category: spirits, wine or sake. */
export default function PourCalculator({ category, initialSaved }: { category: BottleCategory; initialSaved?: PriceItem }) {
  const groupId = useId();
  const inCategory = bottlesIn(category);
  const copy = COPY[category];
  const priceList = usePriceList();
  // Staff see prices but can't change them (the database refuses it too).
  const canEdit = useCanEdit();
  const mine = priceList.items.filter((i) => i.category === category && i.format === 'bottle').map(fromSaved);
  // Once you have bottles of your own here (added, imported or scanned), the examples step aside.
  const hasMine = mine.length > 0;
  const examples = hasMine ? [] : inCategory;
  const first = inCategory[0];
  const start: Bottle = initialSaved ? fromSaved(initialSaved) : (mine[0] ?? first);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<Bottle>(start);
  const [saveName, setSaveName] = useState(start.name);
  const [saveType, setSaveType] = useState(start.type);
  const [saveState, setSaveState] = useState<{ kind: 'idle' | 'saving' | 'saved' | 'error'; message?: string }>({ kind: 'idle' });
  const [bottleCost, setBottleCost] = useState(String(start.cost));
  const [sizeMl, setSizeMl] = useState(start.sizeMl);
  const [pourOz, setPourOz] = useState(String(DEFAULT_POUR_OZ[category]));
  const [wastePct, setWastePct] = useState('0');
  const [targetPct, setTargetPct] = useState(String(DEFAULT_TARGETS[category] * 100));
  const [sellPrice, setSellPrice] = useState('');

  /** Puts a bottle on screen with its own size, cost and defaults. */
  function show(bottle: Bottle) {
    setSelected(bottle);
    setSaveName(bottle.name);
    setSaveType(bottle.type);
    setSaveState({ kind: 'idle' });
    setBottleCost(String(bottle.cost));
    setSizeMl(bottle.sizeMl);
    setPourOz(String(DEFAULT_POUR_OZ[bottle.category]));
    setTargetPct(String(DEFAULT_TARGETS[bottle.category] * 100));
    setSellPrice('');
  }

  function choose(bottle: Bottle) {
    show(bottle);
    track('bottle_selected', { bottle_id: bottle.id, bottle_type: bottle.type, category: bottle.category });
  }

  // An example is on screen but your own bottles just arrived (signed in, or the list loaded):
  // switch to your first bottle, since the examples are hidden now. Never mid-save, when the
  // bottle being saved is about to become the selection.
  if (hasMine && !selected.savedId && saveState.kind !== 'saving') show(mine[0]);

  function filterType(type: string | null) {
    setTypeFilter(type);
    if (type) track('bottle_type_filtered', { calculator: copy.calculator, bottle_type: type });
  }

  const cost = parseNum(bottleCost);
  const pour = parseNum(pourOz);
  const waste = (parseNum(wastePct) ?? 0) / 100;

  const bottleCostCheck = cost === null ? { error: null } : tryCost(() => costPerOz(cost, sizeMl));
  const perOz = cost === null ? null : tryCost(() => costPerOz(cost, sizeMl, waste));
  const perPour =
    perOz?.value != null && pour !== null ? tryCost(() => pourCost(perOz.value as number, pour)) : null;
  const pours = pour !== null ? tryCost(() => poursPerContainer(mlToOz(sizeMl), pour, waste)) : null;

  // One message for anything other than the bottle cost (that one shows under its own box).
  const otherError =
    (perOz?.error && perOz.error !== bottleCostCheck.error ? perOz.error : null) ??
    perPour?.error ??
    pours?.error ??
    null;

  const types = typesOf([...mine, ...examples]);
  const keep = (b: SampleBottle) => typeFilter === null || b.type === typeFilter;
  const matches = searchBottles(query, examples).filter(keep);
  const groups = groupByType(matches);
  const myGroups = groupByType(searchBottles(query, mine).filter(keep));

  async function saveToList() {
    if (cost === null) {
      setSaveState({ kind: 'error', message: 'Enter a bottle cost first.' });
      return;
    }
    setSaveState({ kind: 'saving' });
    try {
      const saved = await priceList.save({
        id: selected.savedId,
        name: saveName,
        type: saveType,
        category,
        format: 'bottle',
        size_ml: sizeMl,
        units_per_case: null,
        cost,
      });
      const bottle = fromSaved(saved);
      setSelected(bottle);
      setSaveName(bottle.name);
      setSaveType(bottle.type);
      setSaveState({ kind: 'saved', message: selected.savedId ? 'Price updated.' : 'Saved to your price list.' });
    } catch (e) {
      setSaveState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not save. Try again.' });
    }
  }

  async function removeFromList() {
    const item = priceList.items.find((i) => i.id === selected.savedId);
    if (!item) return;
    try {
      await priceList.remove(item);
      // Your next bottle, or an example once the last one of yours is gone.
      choose(mine.find((b) => b.savedId !== item.id) ?? first);
    } catch (e) {
      setSaveState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not delete. Try again.' });
    }
  }

  const bottleButton = (b: Bottle, testId: string) => (
    <li key={b.id}>
      <button
        type="button"
        onClick={() => choose(b)}
        data-testid={testId}
        className={
          'w-full rounded-md border px-3 py-2 text-left transition-colors ' +
          (b.id === selected.id ? 'border-brass bg-brass/10' : 'border-transparent hover:border-line hover:bg-panel')
        }
      >
        <div className="text-sm text-cream">{b.name}</div>
        <div className="text-xs text-muted">
          {sizeLabel(b.sizeMl)} · {b.savedId ? 'your price' : 'example'} {formatMoney(b.cost)}
        </div>
      </button>
    </li>
  );

  const chipClass = (active: boolean) =>
    'rounded-full border px-3 py-1 text-xs transition-colors ' +
    (active ? 'border-brass bg-brass text-ink' : 'border-line text-muted hover:border-brass hover:text-cream');

  return (
    <div className="grid gap-6 md:grid-cols-[260px_1fr]">
      <aside className="flex flex-col gap-3">
        <input
          className={inputClass}
          type="search"
          enterKeyHint="search"
          placeholder={copy.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="spirit-search"
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by type">
          <button type="button" className={chipClass(typeFilter === null)} onClick={() => filterType(null)} data-testid="type-filter-all">
            All
          </button>
          {types.map((t) => (
            <button
              key={t}
              type="button"
              className={chipClass(typeFilter === t)}
              onClick={() => filterType(typeFilter === t ? null : t)}
              aria-pressed={typeFilter === t}
              data-testid="type-filter"
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex max-h-52 flex-col gap-3 overflow-y-auto pr-1 md:max-h-[420px]">
          <div className="flex flex-col gap-3 border-b border-line pb-3" data-testid="my-price-list">
            <p className="px-1 text-xs font-medium text-cream">Your price list</p>
            {priceList.loading && <p className="px-1 text-xs text-muted">Loading your prices…</p>}
            {priceList.error && <p className="px-1 text-xs text-bad">{priceList.error}</p>}
            {!priceList.loading && mine.length === 0 && !priceList.error && (
              <p className="px-1 text-xs text-muted">
                Nothing saved yet. Use “+ Add a bottle”, or pick an example below and save it at your price.
              </p>
            )}
            {/* Category names are labels for their lists, not page headings: they sit right under the page's h1. */}
            {myGroups.map((g, i) => (
              <section key={g.type}>
                <p id={`${groupId}-mine-${i}`} className="px-1 pb-1 text-[11px] uppercase tracking-[0.2em] text-brass" data-testid="my-type-group-name">
                  {g.type}
                </p>
                <ul aria-labelledby={`${groupId}-mine-${i}`} className="flex flex-col gap-1">
                  {g.bottles.map((b) => bottleButton(b, 'my-bottle-item'))}
                </ul>
              </section>
            ))}
            {!hasMine && <p className="px-1 pt-1 text-xs font-medium text-cream">Examples</p>}
          </div>
          {groups.map((g, i) => (
            <section key={g.type} data-testid="type-group">
              <p id={`${groupId}-ex-${i}`} className="sticky top-0 bg-ink px-1 pb-1 text-[11px] uppercase tracking-[0.2em] text-brass" data-testid="type-group-name">
                {g.type}
              </p>
              <ul aria-labelledby={`${groupId}-ex-${i}`} className="flex flex-col gap-1">
                {g.bottles.map((b) => bottleButton(b, 'spirit-item'))}
              </ul>
            </section>
          ))}
          {matches.length === 0 && myGroups.length === 0 && <p className="px-3 py-2 text-sm text-muted">{copy.empty}</p>}
        </div>
      </aside>

      <div className="flex flex-col gap-5">
        <div>
          <div className="text-xs uppercase tracking-wider text-brass">{selected.type}</div>
          <h2 className="font-serif text-3xl text-cream" data-testid="calc-spirit-name">
            {selected.name}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {selected.savedId
              ? 'From your price list. Change anything and save to update it.'
              : 'The bottle price shown is an example. Type your own invoice price.'}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Bottle cost ($)" error={amountProblem(bottleCost) ?? bottleCostCheck.error} errorTestId="bottle-cost-error">
            <input
              className={inputClass}
              inputMode="decimal"
              value={bottleCost}
              onChange={(e) => setBottleCost(e.target.value)}
              data-testid="bottle-cost-input"
            />
          </Field>
          <Field label="Bottle size">
            <select
              className={inputClass}
              value={sizeMl}
              onChange={(e) => setSizeMl(Number(e.target.value))}
              data-testid="bottle-size-select"
            >
              {SIZES_ML.map((ml) => (
                <option key={ml} value={ml}>
                  {sizeLabel(ml)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Pour (oz)" error={amountProblem(pourOz)}>
            <input
              className={inputClass}
              inputMode="decimal"
              value={pourOz}
              onChange={(e) => setPourOz(e.target.value)}
              data-testid="pour-oz-input"
            />
          </Field>
          <Field label="Waste %" hint="Spills, over-pours, comps" error={amountProblem(wastePct)}>
            <input
              className={inputClass}
              inputMode="decimal"
              value={wastePct}
              onChange={(e) => setWastePct(e.target.value)}
              data-testid="waste-pct-input"
            />
          </Field>
        </div>

        {otherError && <p className="text-sm text-bad">{otherError}</p>}

        {canEdit && (
        <section className="rounded-xl border border-line bg-panel p-4" data-testid="save-bottle">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <Field label="Name on your list">
              <input
                className={inputClass}
                value={saveName}
                maxLength={120}
                onChange={(e) => setSaveName(e.target.value)}
                data-testid="save-name-input"
              />
            </Field>
            <Field label="Type">
              <input
                className={inputClass}
                list={`types-${category}`}
                value={saveType}
                maxLength={60}
                onChange={(e) => setSaveType(e.target.value)}
                data-testid="save-type-input"
              />
              <datalist id={`types-${category}`}>
                {types.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={saveToList}
                disabled={saveState.kind === 'saving'}
                className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
                data-testid="save-bottle-button"
              >
                {saveState.kind === 'saving' ? 'Saving…' : selected.savedId ? 'Update price' : 'Save to my price list'}
              </button>
              {selected.savedId && (
                <button
                  type="button"
                  onClick={removeFromList}
                  className="rounded-md border border-line px-3 py-2 text-sm text-muted hover:text-bad"
                  data-testid="delete-bottle-button"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
          {saveState.message && (
            <p className={'mt-2 text-sm ' + (saveState.kind === 'error' ? 'text-bad' : 'text-good')} data-testid="save-bottle-message">
              {saveState.message}
            </p>
          )}
        </section>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Cost per oz" value={perOz?.value != null ? formatMoney(perOz.value) : '—'} testId="cost-per-oz" />
          <Stat label="Pour cost" value={perPour?.value != null ? formatMoney(perPour.value) : '—'} testId="pour-cost" />
          <Stat
            label="Pours per bottle"
            value={pours?.value != null ? String(pours.value) : '—'}
            testId="pours-per-bottle"
          />
        </div>

        <PricePanel
          cost={perPour?.value ?? null}
          itemName={selected.name}
          targetPct={targetPct}
          onTargetPct={setTargetPct}
          sellPrice={sellPrice}
          onSellPrice={setSellPrice}
          calculator={copy.calculator}
        />
      </div>
    </div>
  );
}
