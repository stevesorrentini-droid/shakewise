'use client';

import { useState } from 'react';
import {
  DEFAULT_TARGETS,
  KEG_SIZES_OZ,
  formatMoney,
  kegCostPerOz,
  pourCost,
  poursPerContainer,
  unitCostFromCase,
} from '@/lib/costing';
import { track } from '@/lib/analytics';
import { KEG_OPTIONS } from '@/lib/bottle-types';
import { groupByType } from '@/lib/sample-bottles';
import type { PriceItem } from '@/lib/price-list';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';
import { Field, PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';
import { amountProblem } from '@/lib/parse';

const KEGS = [
  { key: 'halfBarrel', label: '1/2 barrel (15.5 gal)' },
  { key: 'quarterBarrel', label: '1/4 barrel (7.75 gal)' },
  { key: 'sixthBarrel', label: '1/6 barrel (5.16 gal)' },
] as const;

type KegKey = (typeof KEGS)[number]['key'];

/** The keg size option closest to a saved keg's size. */
function kegKeyFor(sizeMl: number): KegKey {
  const match = KEG_OPTIONS.find((k) => Math.abs(k.ml - sizeMl) < 50);
  return (match?.key ?? 'halfBarrel') as KegKey;
}

/** Draft beer by the keg, or bottles and cans by the case. Your saved beers too. */
export default function BeerCalculator({ initialSaved }: { initialSaved?: PriceItem }) {
  const priceList = usePriceList();
  // Staff see prices but can't change them (the database refuses it too).
  const canEdit = useCanEdit();
  const myBeers = priceList.items.filter((i) => i.category === 'beer');
  const [selectedId, setSelectedId] = useState<string | null>(initialSaved?.id ?? null);
  const selectedBeer = myBeers.find((b) => b.id === selectedId) ?? null;
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [mode, setMode] = useState<'draft' | 'package'>(initialSaved?.format === 'case' ? 'package' : 'draft');
  const [kegKey, setKegKey] = useState<KegKey>(
    initialSaved?.format === 'keg' ? kegKeyFor(initialSaved.size_ml) : 'halfBarrel',
  );
  const [kegCost, setKegCost] = useState(initialSaved?.format === 'keg' ? String(initialSaved.cost) : '180');
  const [pourOz, setPourOz] = useState('16');
  const [wastePct, setWastePct] = useState('0');
  const [caseCost, setCaseCost] = useState(initialSaved?.format === 'case' ? String(initialSaved.cost) : '36');
  const [unitsPerCase, setUnitsPerCase] = useState(
    initialSaved?.format === 'case' ? String(initialSaved.units_per_case ?? 24) : '24',
  );
  const [targetPct, setTargetPct] = useState(String(DEFAULT_TARGETS.beer * 100));
  const [sellPrice, setSellPrice] = useState('');

  const kegOz = KEG_SIZES_OZ[kegKey];
  const waste = (parseNum(wastePct) ?? 0) / 100;
  const keg = parseNum(kegCost);
  const pour = parseNum(pourOz);
  const caseC = parseNum(caseCost);
  const units = parseNum(unitsPerCase);

  const perOz = mode === 'draft' && keg !== null ? tryCost(() => kegCostPerOz(keg, kegOz, waste)) : null;
  const perPour =
    perOz?.value != null && pour !== null ? tryCost(() => pourCost(perOz.value as number, pour)) : null;
  const pours = mode === 'draft' && pour !== null ? tryCost(() => poursPerContainer(kegOz, pour, waste)) : null;
  const perUnit =
    mode === 'package' && caseC !== null && units !== null ? tryCost(() => unitCostFromCase(caseC, units)) : null;

  const cost = mode === 'draft' ? (perPour?.value ?? null) : (perUnit?.value ?? null);
  const error = mode === 'draft' ? (perOz?.error ?? perPour?.error ?? pours?.error) : perUnit?.error;

  function chooseBeer(beer: PriceItem) {
    setSelectedId(beer.id);
    setSaveMessage(null);
    setSellPrice('');
    if (beer.format === 'keg') {
      setMode('draft');
      setKegKey(kegKeyFor(beer.size_ml));
      setKegCost(String(beer.cost));
    } else {
      setMode('package');
      setCaseCost(String(beer.cost));
      setUnitsPerCase(String(beer.units_per_case ?? 24));
    }
  }

  async function updateBeer() {
    if (!selectedBeer) return;
    const isKeg = mode === 'draft';
    const newCost = parseNum(isKeg ? kegCost : caseCost);
    if (newCost === null) {
      setSaveMessage({ ok: false, text: 'Enter a cost first.' });
      return;
    }
    try {
      await priceList.save({
        ...selectedBeer,
        format: isKeg ? 'keg' : 'case',
        size_ml: isKeg ? (KEG_OPTIONS.find((k) => k.key === kegKey)?.ml ?? selectedBeer.size_ml) : selectedBeer.size_ml,
        cost: newCost,
        units_per_case: isKeg ? null : parseNum(unitsPerCase),
      });
      setSaveMessage({ ok: true, text: 'Price updated.' });
    } catch (e) {
      setSaveMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save. Try again.' });
    }
  }

  async function removeBeer() {
    if (!selectedBeer) return;
    try {
      await priceList.remove(selectedBeer);
      setSelectedId(null);
      setSaveMessage(null);
    } catch (e) {
      setSaveMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not delete. Try again.' });
    }
  }

  function changeMode(next: 'draft' | 'package') {
    setMode(next);
    track('beer_mode_changed', { mode: next });
  }

  const tabClass = (active: boolean) =>
    'rounded-full px-4 py-1.5 text-sm transition-colors ' +
    (active ? 'bg-brass text-ink' : 'text-muted hover:text-cream');

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2" data-testid="my-beers">
        <p className="text-xs font-medium text-cream">Your beers</p>
        {myBeers.length === 0 ? (
          <p className="text-xs text-muted">Nothing saved yet. Use “+ Add a bottle” and choose Beer.</p>
        ) : (
          groupByType(myBeers.map((b) => ({ id: b.id, name: b.name, type: b.type || 'Other', category: 'spirit', sizeMl: b.size_ml, cost: b.cost }))).map((g) => (
            <div key={g.type} className="flex flex-wrap items-center gap-2">
              <span className="w-24 text-[11px] uppercase tracking-[0.2em] text-brass" data-testid="my-beer-type">
                {g.type}
              </span>
              {g.bottles.map((b) => {
                const beer = myBeers.find((x) => x.id === b.id)!;
                return (
                  <button
                    key={beer.id}
                    type="button"
                    onClick={() => chooseBeer(beer)}
                    data-testid="my-beer-item"
                    className={
                      'rounded-md border px-3 py-1.5 text-left text-sm transition-colors ' +
                      (beer.id === selectedId ? 'border-brass bg-brass/10 text-cream' : 'border-line text-cream hover:border-brass')
                    }
                  >
                    {beer.name}{' '}
                    <span className="text-xs text-muted">
                      · {beer.format === 'keg' ? 'keg' : `case of ${beer.units_per_case}`} {formatMoney(beer.cost)}
                    </span>
                  </button>
                );
              })}
            </div>
          ))
        )}
        {selectedBeer && canEdit && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-sm text-muted">
              Editing <span className="text-cream">{selectedBeer.name}</span>. Change the cost below, then
            </span>
            <button type="button" onClick={updateBeer} className="rounded-md bg-brass px-3 py-1 text-sm font-medium text-ink" data-testid="update-beer">
              Update price
            </button>
            <button type="button" onClick={removeBeer} className="rounded-md border border-line px-3 py-1 text-sm text-muted hover:text-bad" data-testid="remove-beer">
              Remove
            </button>
            {saveMessage && (
              <span className={'text-sm ' + (saveMessage.ok ? 'text-good' : 'text-bad')} data-testid="beer-save-message">
                {saveMessage.text}
              </span>
            )}
          </div>
        )}
      </section>

      <div className="flex w-fit gap-1 rounded-full border border-line p-1">
        <button type="button" className={tabClass(mode === 'draft')} onClick={() => changeMode('draft')} data-testid="beer-mode-draft">
          Draft
        </button>
        <button type="button" className={tabClass(mode === 'package')} onClick={() => changeMode('package')} data-testid="beer-mode-package">
          Bottles &amp; cans
        </button>
      </div>

      {mode === 'draft' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Keg size">
            <select className={inputClass} value={kegKey} onChange={(e) => setKegKey(e.target.value as KegKey)} data-testid="keg-size-select">
              {KEGS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Keg cost ($)" error={amountProblem(kegCost)}>
            <input className={inputClass} inputMode="decimal" value={kegCost} onChange={(e) => setKegCost(e.target.value)} data-testid="keg-cost-input" />
          </Field>
          <Field label="Pour (oz)" error={amountProblem(pourOz)}>
            <input className={inputClass} inputMode="decimal" value={pourOz} onChange={(e) => setPourOz(e.target.value)} data-testid="beer-pour-oz-input" />
          </Field>
          <Field label="Foam & line loss %" hint="Often the biggest hidden cost on draft" error={amountProblem(wastePct)}>
            <input className={inputClass} inputMode="decimal" value={wastePct} onChange={(e) => setWastePct(e.target.value)} data-testid="beer-waste-pct-input" />
          </Field>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Case cost ($)" error={amountProblem(caseCost)}>
            <input className={inputClass} inputMode="decimal" value={caseCost} onChange={(e) => setCaseCost(e.target.value)} data-testid="case-cost-input" />
          </Field>
          <Field label="Bottles or cans per case" error={amountProblem(unitsPerCase)}>
            <input className={inputClass} inputMode="numeric" value={unitsPerCase} onChange={(e) => setUnitsPerCase(e.target.value)} data-testid="units-per-case-input" />
          </Field>
        </div>
      )}

      {error && <p className="text-sm text-bad">{error}</p>}

      {mode === 'draft' ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Cost per oz" value={perOz?.value != null ? formatMoney(perOz.value) : '—'} testId="beer-cost-per-oz" />
          <Stat label="Pour cost" value={perPour?.value != null ? formatMoney(perPour.value) : '—'} testId="beer-pour-cost" />
          <Stat label="Pours per keg" value={pours?.value != null ? String(pours.value) : '—'} testId="beer-pours-per-keg" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Cost per bottle or can" value={perUnit?.value != null ? formatMoney(perUnit.value) : '—'} testId="beer-unit-cost" />
        </div>
      )}

      <PricePanel
        cost={cost}
        itemName={selectedBeer ? selectedBeer.name : mode === 'draft' ? 'this draft pour' : 'this bottle or can'}
        targetPct={targetPct}
        onTargetPct={setTargetPct}
        sellPrice={sellPrice}
        onSellPrice={setSellPrice}
        prefix="beer-"
        calculator="beer"
      />
    </div>
  );
}
