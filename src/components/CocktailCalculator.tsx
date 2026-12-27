'use client';

import { useState } from 'react';
import {
  formatMoney,
  ozToMl,
  unitCostFor,
  type IngredientUnit,
  type PurchaseUnit,
} from '@/lib/costing';
import { track } from '@/lib/analytics';
import { unitPriceOf, type PriceItem } from '@/lib/price-list';
import { batchCosts, costPerMl as batchCostPerMl, isBatch, linkedRow, yieldMl, YIELD_UNITS, type BatchCost, type BatchInfo } from '@/lib/batches';
import {
  addBottleToRows,
  blankBatch,
  blankCocktail,
  exampleOldFashioned,
  isUntouchedExample,
  withoutExample,
  fillFromBottle,
  ingredient,
  type BottleChoice,
  type IngredientRow,
  type SavedCocktail,
} from '@/lib/cocktails';
import { SAMPLE_BOTTLES, hasExamplePrice } from '@/lib/sample-bottles';
import { useCocktailStore, type Change } from './useCocktailStore';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';
import { SpecEditor, SpecSheetButtons } from './CocktailSpec';
import { PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';
import { amountProblem } from '@/lib/parse';
import { defaultLeaveOut, newPlan } from '@/lib/batch-plan';
import { openBatch } from '@/lib/tool-events';
import { newId } from '@/lib/cocktails';

const USE_UNITS: IngredientUnit[] = ['oz', 'ml', 'dash', 'each'];
const BUY_UNITS: PurchaseUnit[] = ['ml', 'L', 'oz', 'dash', 'each'];

const CATEGORY_LABEL: Record<PriceItem['category'], string> = { spirit: 'spirits', wine: 'wine', sake: 'sake', beer: 'beer' };
const CATEGORIES = ['spirit', 'wine', 'sake', 'beer'] as const;

/** Input style without the full-width rule, for fields that set their own width. */
const fieldClass = inputClass.replace('w-full ', '');

/** Columns of one ingredient on wide screens: name, amount, purchase, cost, remove. */
const ROW_GRID = 'xl:grid-cols-[minmax(0,1fr)_160px_280px_64px_24px] xl:gap-2';

/**
 * The bottles you can add to a spec: your price list first, then examples for the
 * categories where you have no bottles of your own yet.
 * Option values are "mine:<id>" or "example:<id>".
 */
function BottleOptions({ mine, houseMade = [] }: { mine: PriceItem[]; houseMade?: BatchCost[] }) {
  return (
    <>
      {houseMade.length > 0 && (
        <optgroup label="Your house-made">
          {houseMade.map((b) => {
            const perMl = batchCostPerMl(b);
            return (
              <option key={b.id} value={`batch:${b.id}`}>
                {b.name} · {perMl === null ? 'needs prices' : `${formatMoney(perMl * ozToMl(1))}/oz`}
              </option>
            );
          })}
        </optgroup>
      )}
      {CATEGORIES.map((cat) => {
        const options = mine.filter((item) => item.category === cat);
        if (options.length === 0) return null;
        return (
          <optgroup key={`mine-${cat}`} label={`Your ${CATEGORY_LABEL[cat]}`}>
            {options.map((item) => (
              <option key={item.id} value={`mine:${item.id}`}>
                {item.name} · {formatMoney(item.cost)}
              </option>
            ))}
          </optgroup>
        );
      })}
      {CATEGORIES.map((cat) => {
        // Your own bottles in a category replace its examples.
        if (mine.some((item) => item.category === cat)) return null;
        const options = SAMPLE_BOTTLES.filter((b) => b.category === cat);
        if (options.length === 0) return null;
        return (
          <optgroup key={`example-${cat}`} label={`Example ${CATEGORY_LABEL[cat]} (sample prices)`}>
            {options.map((b) => (
              <option key={b.id} value={`example:${b.id}`}>
                {b.name} · {formatMoney(b.cost)} (example)
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}

function rowCost(r: IngredientRow) {
  const qty = parseNum(r.quantity);
  const price = parseNum(r.price);
  const size = parseNum(r.size);
  if (qty === null || price === null || size === null) return { value: null, error: null };
  return tryCost(() => qty * unitCostFor(price, size, r.buyUnit, r.unit));
}

/** Cocktails: cost a spec ingredient by ingredient. Synced to the account when signed in. */
/** `initialId`: open on this cocktail (from search) once it's loaded. */
export default function CocktailCalculator({ initialId }: { initialId?: string } = {}) {
  const store = useCocktailStore();
  const canEdit = useCanEdit();
  const [fallback] = useState(exampleOldFashioned);
  // The starter example steps aside once you have a cocktail of your own.
  const cocktails = store.cocktails.length > 0 ? withoutExample(store.cocktails) : [fallback];
  const [selectedId, setSelectedId] = useState<string>(() => initialId ?? cocktails[0].id);

  const selected = cocktails.find((c) => c.id === selectedId) ?? cocktails[0];

  // Every change is saved straight away (this device), or shortly after you stop typing (account).
  function commit(next: SavedCocktail[], change: Change) {
    // A hidden untouched example still saved (this device or the account) is removed for good.
    const hidden = store.cocktails.find((c) => isUntouchedExample(c) && !next.some((n) => n.id === c.id));
    store.commit(next, hidden && !change.deleted ? { ...change, deleted: hidden.id } : change);
  }

  function update(patch: Partial<SavedCocktail>) {
    commit(
      cocktails.map((c) => (c.id === selected.id ? { ...c, ...patch } : c)),
      { saved: selected.id },
    );
  }

  function updateRow(id: string, patch: Partial<IngredientRow>) {
    update({ rows: selected.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  }

  function addCocktail() {
    const fresh = blankCocktail();
    // Your first cocktail replaces the untouched example.
    const kept = cocktails.filter((c) => !isUntouchedExample(c));
    commit([...kept, fresh], { saved: fresh.id });
    setSelectedId(fresh.id);
    track('cocktail_created', { cocktail_count: kept.length + 1 });
  }

  function addHouseMade() {
    const fresh = blankBatch();
    commit([...cocktails, fresh], { saved: fresh.id });
    setSelectedId(fresh.id);
    track('house_made_created', { count: cocktails.filter(isBatch).length + 1 });
  }

  /** Batch: open the Batches tab at this cocktail's batch (a new one, the first time). */
  async function batchSelected() {
    let planId = selected.batchPlans?.[0]?.id;
    if (!planId) {
      const plan = newPlan(newId(), defaultLeaveOut(selected.rows));
      planId = plan.id;
      update({ batchPlans: [plan] });
      track('batch_created', { from: 'cocktail', signed_in: store.syncedToAccount });
    }
    // The Batches tab loads the list again: send this edit (and any still typing) first.
    await store.flush();
    openBatch(planId);
  }

  function deleteSelected() {
    if (cocktails.length <= 1) return;
    const next = cocktails.filter((c) => c.id !== selected.id);
    commit(next, { deleted: selected.id });
    setSelectedId(next[0].id);
  }

  const priceList = usePriceList();
  const byId = new Map(priceList.items.map((item) => [item.id, item]));
  // House-made recipes cost what's in them; a linked one reprices every drink that uses it.
  const batches = batchCosts(cocktails, byId);
  const rows = selected.rows.map((r) => linkedRow(r, byId, batches));
  const selectedIsBatch = isBatch(selected);
  // A house-made recipe uses bottles only (never another house-made recipe), so costs can't loop.
  const houseMadeChoices = selectedIsBatch ? [] : [...batches.values()];
  const costs = rows.map(rowCost);

  /** Turns a picker value ("mine:<id>" / "example:<id>") into a bottle. */
  function choiceFrom(value: string): BottleChoice | null {
    const split = value.indexOf(':');
    const source = value.slice(0, split);
    const id = value.slice(split + 1);
    if (source === 'batch') {
      const b = batches.get(id);
      if (!b) return null;
      return { name: b.name, category: 'house_made', cost: b.cost ?? 0, sizeMl: b.yieldMl ?? 1000, batchId: b.id };
    }
    if (source === 'mine') {
      const item = byId.get(id);
      if (!item) return null;
      const unit = unitPriceOf(item);
      return { name: item.name, category: item.category, cost: unit.cost, sizeMl: unit.sizeMl, priceItemId: item.id };
    }
    const sample = SAMPLE_BOTTLES.find((b) => b.id === id);
    return sample ? { name: sample.name, category: sample.category, cost: sample.cost, sizeMl: sample.sizeMl } : null;
  }

  function trackChoice(b: BottleChoice) {
    track('cocktail_bottle_added', { source: b.batchId ? 'house_made' : b.priceItemId ? 'price_list' : 'example', category: b.category });
    if (b.priceItemId) track('cocktail_ingredient_linked', { category: b.category });
  }

  function chooseForRow(rowId: string, value: string) {
    const b = choiceFrom(value);
    const current = selected.rows.find((x) => x.id === rowId);
    if (!b || !current) return;
    updateRow(rowId, fillFromBottle(current, b));
    trackChoice(b);
  }

  function addBottle(value: string) {
    const b = choiceFrom(value);
    if (!b) return;
    update({ rows: addBottleToRows(selected.rows, b) });
    trackChoice(b);
  }
  const firstError = costs.find((c) => c.error)?.error ?? null;
  const allFilled = costs.length > 0 && costs.every((c) => c.value !== null);
  const total = allFilled ? costs.reduce((sum, c) => sum + (c.value as number), 0) : null;

  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr]">
      <aside className="flex flex-col gap-2">
        {canEdit && (
        <>
        <button
          type="button"
          onClick={addCocktail}
          data-testid="new-cocktail"
          className="rounded-md border border-brass px-3 py-2 text-sm font-medium text-brass hover:bg-brass/10"
        >
          + New cocktail
        </button>
        <button
          type="button"
          onClick={addHouseMade}
          data-testid="new-house-made"
          className="rounded-md border border-line px-3 py-2 text-sm text-cream hover:border-brass"
        >
          + New house-made
          <span className="block text-xs text-muted">Syrup, infusion or batch</span>
        </button>
        </>
        )}
        <ul className="flex flex-col gap-1">
          {cocktails.filter((c) => !isBatch(c)).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setSelectedId(c.id)}
                data-testid="cocktail-item-name"
                className={
                  'w-full rounded-md border px-3 py-2 text-left text-sm text-cream transition-colors ' +
                  (c.id === selected.id ? 'border-brass bg-brass/10' : 'border-transparent hover:border-line hover:bg-panel')
                }
              >
                {c.name || 'Untitled'}
              </button>
            </li>
          ))}
        </ul>
        {cocktails.some(isBatch) && (
          <>
            <p className="px-1 pt-2 text-xs font-medium uppercase tracking-wider text-muted">House-made</p>
            <ul className="flex flex-col gap-1">
              {cocktails.filter(isBatch).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    data-testid="house-made-item-name"
                    className={
                      'w-full rounded-md border px-3 py-2 text-left text-sm text-cream transition-colors ' +
                      (c.id === selected.id ? 'border-brass bg-brass/10' : 'border-transparent hover:border-line hover:bg-panel')
                    }
                  >
                    {c.name || 'Untitled'}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <SyncNote status={store.status} error={store.error} />
      </aside>

      {/* min-w-0 lets the ingredient table scroll inside its box instead of widening the whole page on phones. */}
      <div className="flex min-w-0 flex-col gap-5">
        {/* Staff read the spec; the fields are locked (the database refuses changes from Staff too). */}
        <fieldset disabled={!canEdit} className="contents" data-testid="cocktail-editor">
        <div className="flex items-end gap-3">
          <label className="flex flex-1 flex-col gap-1.5 text-sm">
            <span className="text-muted">{selectedIsBatch ? 'House-made name (e.g. Demerara syrup)' : 'Cocktail name'}</span>
            <input
              className={inputClass + ' font-serif text-2xl'}
              value={selected.name}
              maxLength={120}
              onChange={(e) => update({ name: e.target.value })}
              data-testid="cocktail-name"
            />
          </label>
          {!selectedIsBatch && (
            <button
              type="button"
              onClick={() => void batchSelected()}
              className="rounded-md border border-brass px-3 py-2 text-sm font-medium text-brass hover:bg-brass/10"
              data-testid="batch-cocktail"
            >
              Batch
            </button>
          )}
          <button
            type="button"
            onClick={deleteSelected}
            disabled={cocktails.length <= 1}
            className="rounded-md border border-line px-3 py-2 text-sm text-muted hover:text-bad disabled:opacity-40"
            data-testid="delete-cocktail"
          >
            Delete
          </button>
        </div>

        {/* Phones and tablets: one card per ingredient. Wide screens: a table-like grid. */}
        <div className="flex flex-col gap-3 xl:gap-0 xl:overflow-hidden xl:rounded-xl xl:border xl:border-line">
          <div className={'hidden bg-panel px-3 py-2 text-xs uppercase tracking-wider text-muted xl:grid ' + ROW_GRID}>
            <span>Ingredient</span>
            <span>Amount</span>
            <span>You buy it at</span>
            <span className="text-right">Cost</span>
            <span />
          </div>
          {rows.map((r, i) => (
            <div
              key={r.id}
              className={
                'grid grid-cols-1 gap-3 rounded-xl border border-line bg-ink p-3 text-sm xl:items-center xl:rounded-none xl:border-0 xl:border-t xl:px-3 xl:py-2 ' +
                ROW_GRID
              }
              data-testid="ingredient-row"
            >
              <div className="min-w-0">
                <input
                  className={inputClass}
                  placeholder="e.g. Lime juice"
                  value={r.name}
                  maxLength={120}
                  onChange={(e) => updateRow(r.id, { name: e.target.value })}
                  aria-label={`Ingredient ${i + 1} name`}
                />
                {r.batchId && batches.has(r.batchId) ? (
                  <div className="mt-1 flex items-center gap-2 text-xs" data-testid="linked-house-made">
                    <span className="text-good">Your house-made {batches.get(r.batchId)?.name}</span>
                    <button
                      type="button"
                      className="text-muted hover:text-cream"
                      onClick={() => updateRow(r.id, { batchId: undefined, price: r.price, size: r.size, buyUnit: r.buyUnit })}
                      data-testid="unlink-house-made"
                    >
                      Unlink
                    </button>
                  </div>
                ) : r.priceItemId && byId.has(r.priceItemId) ? (
                  <div className="mt-1 flex items-center gap-2 text-xs" data-testid="linked-bottle">
                    <span className="text-good">Linked to your price list</span>
                    <button
                      type="button"
                      className="text-muted hover:text-cream"
                      onClick={() => updateRow(r.id, { priceItemId: undefined, price: r.price, size: r.size, buyUnit: r.buyUnit })}
                      data-testid="unlink-bottle"
                    >
                      Unlink
                    </button>
                  </div>
                ) : (
                  <>
                    <select
                      className="mt-1.5 w-full min-w-0 rounded-md border border-line bg-panel px-2 py-1 text-xs text-brass focus:border-brass focus:outline-none"
                      value=""
                      onChange={(e) => chooseForRow(r.id, e.target.value)}
                      aria-label={`Ingredient ${i + 1}: choose a bottle`}
                      data-testid="link-bottle-select"
                    >
                      <option value="">
                        {priceList.items.length > 0
                          ? 'Choose from your bottles or examples…'
                          : 'Choose an example bottle…'}
                      </option>
                      <BottleOptions mine={priceList.items} houseMade={houseMadeChoices} />
                    </select>
                    {hasExamplePrice(r) && (
                      <p className="mt-1 text-xs text-warn" data-testid="example-price-note">
                        Example price. Enter your invoice price.
                      </p>
                    )}
                  </>
                )}
              </div>

              <div>
                <span className="mb-1 block text-xs text-muted xl:hidden">Amount</span>
                <div className="flex gap-1.5">
                  <input
                    className={fieldClass + ' min-w-0 flex-1'}
                    inputMode="decimal"
                    placeholder="0.75"
                    value={r.quantity}
                    onChange={(e) => updateRow(r.id, { quantity: e.target.value })}
                    aria-label={`Ingredient ${i + 1} amount`}
                  />
                  <select
                    className={fieldClass + ' w-24 shrink-0'}
                    value={r.unit}
                    onChange={(e) => updateRow(r.id, { unit: e.target.value as IngredientUnit })}
                    aria-label={`Ingredient ${i + 1} unit`}
                  >
                    {USE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="mb-1 block text-xs text-muted xl:hidden">You buy it at</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-muted">$</span>
                  <input
                    className={fieldClass + ' min-w-0 flex-1'}
                    inputMode="decimal"
                    placeholder="28"
                    value={r.price}
                    onChange={(e) => updateRow(r.id, { price: e.target.value, priceItemId: undefined, batchId: undefined })}
                    aria-label={`Ingredient ${i + 1} price`}
                  />
                  <span className="text-muted">for</span>
                  <input
                    className={fieldClass + ' min-w-0 flex-1'}
                    inputMode="decimal"
                    placeholder="750"
                    value={r.size}
                    onChange={(e) => updateRow(r.id, { size: e.target.value, priceItemId: undefined, batchId: undefined })}
                    aria-label={`Ingredient ${i + 1} purchase size`}
                  />
                  <select
                    className={fieldClass + ' w-20 shrink-0'}
                    value={r.buyUnit}
                    onChange={(e) => updateRow(r.id, { buyUnit: e.target.value as PurchaseUnit, priceItemId: undefined, batchId: undefined })}
                    aria-label={`Ingredient ${i + 1} purchase unit`}
                  >
                    {BUY_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(amountProblem(r.quantity) ?? amountProblem(r.price) ?? amountProblem(r.size)) && (
                <p className="text-xs text-bad xl:col-span-5" data-testid="ingredient-problem">
                  {amountProblem(r.quantity) ?? amountProblem(r.price) ?? amountProblem(r.size)}
                </p>
              )}
              <div className="flex items-center justify-between xl:contents">
                <span className="tabular-nums text-cream xl:text-right">
                  <span className="text-muted xl:hidden">Cost </span>
                  {costs[i].value !== null ? formatMoney(costs[i].value as number) : '—'}
                </span>
                <button
                  type="button"
                  onClick={() => update({ rows: selected.rows.filter((x) => x.id !== r.id) })}
                  disabled={selected.rows.length <= 1}
                  className="px-2 py-1.5 text-muted hover:text-bad disabled:opacity-30 xl:px-0"
                  aria-label={`Remove ingredient ${i + 1}`}
                >
                  <span className="xl:hidden">Remove</span>
                  <span className="hidden text-lg xl:inline">×</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            className="w-full min-w-0 rounded-md border border-brass/60 bg-panel px-3 py-2.5 text-sm font-medium text-brass focus:border-brass focus:outline-none sm:w-72"
            value=""
            onChange={(e) => addBottle(e.target.value)}
            aria-label="Add a bottle to this cocktail"
            data-testid="add-bottle-to-cocktail"
          >
            <option value="">
              {priceList.items.length > 0 ? '+ Add from your bottles' : '+ Add an example bottle'}
            </option>
            <BottleOptions mine={priceList.items} houseMade={houseMadeChoices} />
          </select>
          <button
            type="button"
            onClick={() => update({ rows: [...selected.rows, ingredient('', '', 'oz', '', '750', 'ml')] })}
            className="-my-1 w-fit py-1 text-sm font-medium text-brass hover:underline"
            data-testid="add-ingredient"
          >
            + Add ingredient by hand
          </button>
        </div>

        {firstError && <p className="text-sm text-bad">{firstError}</p>}

        {selectedIsBatch ? (
          <HouseMadeYield cocktail={selected} cost={total} onChange={(batch) => update({ batch })} />
        ) : (
        <>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="Cost per serving"
            value={total !== null ? formatMoney(total) : '—'}
            testId="cocktail-cost-per-serving"
          />
        </div>

        <PricePanel
          cost={total}
          itemName={selected.name || 'this cocktail'}
          targetPct={selected.targetPct}
          onTargetPct={(v) => update({ targetPct: v })}
          sellPrice={selected.sellPrice}
          onSellPrice={(v) => update({ sellPrice: v })}
          prefix="cocktail-"
          calculator="cocktail"
        />
        </>
        )}

        <SpecEditor cocktail={selected} onChange={(spec) => update({ spec })} />
        </fieldset>
        <SpecSheetButtons selected={selected} all={cocktails} />
      </div>
    </div>
  );
}

/**
 * Signed out, cocktails live in this browser. Signing up takes them into the new account; signing in to
 * an account that already has cocktails shows that account's, and these stay here (the lists never mix).
 */
export const DEVICE_NOTE =
  "Saved on this device only. Sign up to keep them on every device. If you sign in to an account that already has cocktails, you'll see that account's instead.";

function SyncNote({ status, error }: { status: ReturnType<typeof useCocktailStore>['status']; error: string | null }) {
  const text: Record<typeof status, string> = {
    device: DEVICE_NOTE,
    loading: 'Loading your cocktails…',
    saving: 'Saving to your account…',
    saved: 'Saved to your account.',
    error: error ? `Not saved: ${error}` : 'Not saved. Check your connection.',
  };
  return (
    <p className={'px-1 text-xs ' + (status === 'error' ? 'text-bad' : 'text-muted/70')} data-testid="cocktail-sync-status">
      {text[status]}
    </p>
  );
}

/** A house-made recipe: how much one batch makes, what it costs, and the cost per oz used in drinks. */
function HouseMadeYield({ cocktail, cost, onChange }: { cocktail: SavedCocktail; cost: number | null; onChange: (b: BatchInfo) => void }) {
  const batch = cocktail.batch as BatchInfo;
  const made = yieldMl(batch);
  const perOz = cost !== null && made ? (cost / made) * ozToMl(1) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">One batch makes</span>
          <input
            className={fieldClass + ' w-28'}
            inputMode="decimal"
            value={batch.yieldAmount}
            maxLength={20}
            onChange={(e) => onChange({ ...batch, yieldAmount: e.target.value })}
            data-testid="house-made-yield"
          />
        </label>
        <select
          className={fieldClass + ' w-24'}
          value={batch.yieldUnit}
          onChange={(e) => onChange({ ...batch, yieldUnit: e.target.value as BatchInfo['yieldUnit'] })}
          aria-label="Yield unit"
          data-testid="house-made-yield-unit"
        >
          {YIELD_UNITS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      {made === null && <p className="text-sm text-bad">Enter how much one batch makes.</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Batch cost" value={cost !== null ? formatMoney(cost) : '—'} testId="house-made-cost" />
        <Stat label="Cost per oz" value={perOz !== null ? formatMoney(perOz) : '—'} testId="house-made-per-oz" />
      </div>
      <p className="text-sm text-muted">
        Use it in a cocktail from <span className="text-cream">+ Add from your bottles → Your house-made</span>. Its cost follows your bottle prices.
      </p>
    </div>
  );
}
