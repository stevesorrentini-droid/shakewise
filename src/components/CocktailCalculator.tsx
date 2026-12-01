'use client';

import { useState } from 'react';
import {
  formatMoney,
  unitCostFor,
  type IngredientUnit,
  type PurchaseUnit,
} from '@/lib/costing';
import { track } from '@/lib/analytics';
import { unitPriceOf, type PriceItem } from '@/lib/price-list';
import { blankCocktail, exampleOldFashioned, ingredient, type IngredientRow, type SavedCocktail } from '@/lib/cocktails';
import { useCocktailStore, type Change } from './useCocktailStore';
import { usePriceList } from './usePriceList';
import { PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';

const USE_UNITS: IngredientUnit[] = ['oz', 'ml', 'dash', 'each'];
const BUY_UNITS: PurchaseUnit[] = ['ml', 'L', 'oz', 'dash', 'each'];

const CATEGORY_LABEL: Record<PriceItem['category'], string> = { spirit: 'Spirits', wine: 'Wine', sake: 'Sake', beer: 'Beer' };

/**
 * A linked ingredient always uses the bottle's current price and size from the
 * price list, so a price change there reprices every cocktail that uses it.
 */
function withListPrice(r: IngredientRow, byId: Map<string, PriceItem>): IngredientRow {
  const item = r.priceItemId ? byId.get(r.priceItemId) : undefined;
  if (!item) return r;
  const unit = unitPriceOf(item);
  return { ...r, price: String(unit.cost), size: String(unit.sizeMl), buyUnit: 'ml' };
}

function rowCost(r: IngredientRow) {
  const qty = parseNum(r.quantity);
  const price = parseNum(r.price);
  const size = parseNum(r.size);
  if (qty === null || price === null || size === null) return { value: null, error: null };
  return tryCost(() => qty * unitCostFor(price, size, r.buyUnit, r.unit));
}

/** Cocktails: cost a spec ingredient by ingredient. Synced to the account when signed in. */
export default function CocktailCalculator() {
  const store = useCocktailStore();
  const [fallback] = useState(exampleOldFashioned);
  const cocktails = store.cocktails.length > 0 ? store.cocktails : [fallback];
  const [selectedId, setSelectedId] = useState<string>(() => cocktails[0].id);

  const selected = cocktails.find((c) => c.id === selectedId) ?? cocktails[0];

  // Every change is saved straight away (this device), or shortly after you stop typing (account).
  function commit(next: SavedCocktail[], change: Change) {
    store.commit(next, change);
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
    commit([...cocktails, fresh], { saved: fresh.id });
    setSelectedId(fresh.id);
    track('cocktail_created', { cocktail_count: cocktails.length + 1 });
  }

  function deleteSelected() {
    if (cocktails.length <= 1) return;
    const next = cocktails.filter((c) => c.id !== selected.id);
    commit(next, { deleted: selected.id });
    setSelectedId(next[0].id);
  }

  const priceList = usePriceList();
  const byId = new Map(priceList.items.map((item) => [item.id, item]));
  const rows = selected.rows.map((r) => withListPrice(r, byId));
  const costs = rows.map(rowCost);

  function linkRow(rowId: string, itemId: string) {
    const item = byId.get(itemId);
    if (!item) return;
    const current = selected.rows.find((x) => x.id === rowId);
    const unit = unitPriceOf(item);
    updateRow(rowId, {
      priceItemId: item.id,
      name: item.name,
      price: String(unit.cost),
      size: String(unit.sizeMl),
      buyUnit: 'ml',
      unit: current && (current.unit === 'oz' || current.unit === 'ml') ? current.unit : 'oz',
    });
    track('cocktail_ingredient_linked', { category: item.category });
  }
  const firstError = costs.find((c) => c.error)?.error ?? null;
  const allFilled = costs.length > 0 && costs.every((c) => c.value !== null);
  const total = allFilled ? costs.reduce((sum, c) => sum + (c.value as number), 0) : null;

  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr]">
      <aside className="flex flex-col gap-2">
        <button
          type="button"
          onClick={addCocktail}
          data-testid="new-cocktail"
          className="rounded-md border border-brass px-3 py-2 text-sm font-medium text-brass hover:bg-brass/10"
        >
          + New cocktail
        </button>
        <ul className="flex flex-col gap-1">
          {cocktails.map((c) => (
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
        <SyncNote status={store.status} error={store.error} />
      </aside>

      <div className="flex flex-col gap-5">
        <div className="flex items-end gap-3">
          <label className="flex flex-1 flex-col gap-1.5 text-sm">
            <span className="text-muted">Cocktail name</span>
            <input
              className={inputClass + ' font-serif text-2xl'}
              value={selected.name}
              onChange={(e) => update({ name: e.target.value })}
              data-testid="cocktail-name"
            />
          </label>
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

        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-panel text-left text-xs uppercase tracking-wider text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Ingredient</th>
                <th className="px-3 py-2 font-medium">Amount</th>
                <th className="px-3 py-2 font-medium">You buy it at</th>
                <th className="px-3 py-2 text-right font-medium">Cost</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className="border-t border-line align-middle" data-testid="ingredient-row">
                  <td className="px-3 py-2">
                    <input
                      className={inputClass + ' min-w-[200px]'}
                      placeholder="e.g. Lime juice"
                      value={r.name}
                      onChange={(e) => updateRow(r.id, { name: e.target.value })}
                      aria-label={`Ingredient ${i + 1} name`}
                    />
                    {priceList.signedIn && priceList.items.length > 0 && (
                      r.priceItemId && byId.has(r.priceItemId) ? (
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
                        <select
                          className="mt-1 w-full bg-transparent text-xs text-brass focus:outline-none"
                          value=""
                          onChange={(e) => linkRow(r.id, e.target.value)}
                          aria-label={`Ingredient ${i + 1}: use a bottle from my price list`}
                          data-testid="link-bottle-select"
                        >
                          <option value="">Use a bottle from my list…</option>
                          {(['spirit', 'wine', 'sake', 'beer'] as const).map((cat) => {
                            const options = priceList.items.filter((item) => item.category === cat);
                            if (options.length === 0) return null;
                            return (
                              <optgroup key={cat} label={CATEGORY_LABEL[cat]}>
                                {options.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name} · {formatMoney(item.cost)}
                                  </option>
                                ))}
                              </optgroup>
                            );
                          })}
                        </select>
                      )
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1.5">
                      <input
                        className={inputClass + ' w-20'}
                        inputMode="decimal"
                        placeholder="0.75"
                        value={r.quantity}
                        onChange={(e) => updateRow(r.id, { quantity: e.target.value })}
                        aria-label={`Ingredient ${i + 1} amount`}
                      />
                      <select
                        className={inputClass + ' w-24 min-w-[88px]'}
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
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted">$</span>
                      <input
                        className={inputClass + ' w-24 min-w-[88px]'}
                        inputMode="decimal"
                        placeholder="28"
                        value={r.price}
                        onChange={(e) => updateRow(r.id, { price: e.target.value, priceItemId: undefined })}
                        aria-label={`Ingredient ${i + 1} price`}
                      />
                      <span className="text-muted">for</span>
                      <input
                        className={inputClass + ' w-20'}
                        inputMode="decimal"
                        placeholder="750"
                        value={r.size}
                        onChange={(e) => updateRow(r.id, { size: e.target.value, priceItemId: undefined })}
                        aria-label={`Ingredient ${i + 1} purchase size`}
                      />
                      <select
                        className={inputClass + ' w-24 min-w-[88px]'}
                        value={r.buyUnit}
                        onChange={(e) => updateRow(r.id, { buyUnit: e.target.value as PurchaseUnit, priceItemId: undefined })}
                        aria-label={`Ingredient ${i + 1} purchase unit`}
                      >
                        {BUY_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-cream">
                    {costs[i].value !== null ? formatMoney(costs[i].value as number) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => update({ rows: selected.rows.filter((x) => x.id !== r.id) })}
                      disabled={selected.rows.length <= 1}
                      className="px-2 text-muted hover:text-bad disabled:opacity-30"
                      aria-label={`Remove ingredient ${i + 1}`}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={() => update({ rows: [...selected.rows, ingredient('', '', 'oz', '', '750', 'ml')] })}
          className="w-fit text-sm font-medium text-brass hover:underline"
          data-testid="add-ingredient"
        >
          + Add ingredient
        </button>

        {firstError && <p className="text-sm text-bad">{firstError}</p>}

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
      </div>
    </div>
  );
}

function SyncNote({ status, error }: { status: ReturnType<typeof useCocktailStore>['status']; error: string | null }) {
  const text: Record<typeof status, string> = {
    device: 'Saved on this device only. Sign in to keep them on every device.',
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
