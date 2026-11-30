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
import { Field, PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';

const KEGS = [
  { key: 'halfBarrel', label: '1/2 barrel (15.5 gal)' },
  { key: 'quarterBarrel', label: '1/4 barrel (7.75 gal)' },
  { key: 'sixthBarrel', label: '1/6 barrel (5.16 gal)' },
] as const;

type KegKey = (typeof KEGS)[number]['key'];

/** Draft beer by the keg, or bottles and cans by the case. */
export default function BeerCalculator() {
  const [mode, setMode] = useState<'draft' | 'package'>('draft');
  const [kegKey, setKegKey] = useState<KegKey>('halfBarrel');
  const [kegCost, setKegCost] = useState('180');
  const [pourOz, setPourOz] = useState('16');
  const [wastePct, setWastePct] = useState('0');
  const [caseCost, setCaseCost] = useState('36');
  const [unitsPerCase, setUnitsPerCase] = useState('24');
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

  function changeMode(next: 'draft' | 'package') {
    setMode(next);
    track('beer_mode_changed', { mode: next });
  }

  const tabClass = (active: boolean) =>
    'rounded-full px-4 py-1.5 text-sm transition-colors ' +
    (active ? 'bg-brass text-ink' : 'text-muted hover:text-cream');

  return (
    <div className="flex flex-col gap-5">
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
          <Field label="Keg cost ($)">
            <input className={inputClass} inputMode="decimal" value={kegCost} onChange={(e) => setKegCost(e.target.value)} data-testid="keg-cost-input" />
          </Field>
          <Field label="Pour (oz)">
            <input className={inputClass} inputMode="decimal" value={pourOz} onChange={(e) => setPourOz(e.target.value)} data-testid="beer-pour-oz-input" />
          </Field>
          <Field label="Foam & line loss %" hint="Often the biggest hidden cost on draft">
            <input className={inputClass} inputMode="decimal" value={wastePct} onChange={(e) => setWastePct(e.target.value)} data-testid="beer-waste-pct-input" />
          </Field>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Case cost ($)">
            <input className={inputClass} inputMode="decimal" value={caseCost} onChange={(e) => setCaseCost(e.target.value)} data-testid="case-cost-input" />
          </Field>
          <Field label="Bottles or cans per case">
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
        itemName={mode === 'draft' ? 'this draft pour' : 'this bottle or can'}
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
