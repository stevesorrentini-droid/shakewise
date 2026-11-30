'use client';

import { useState } from 'react';
import {
  DEFAULT_TARGETS,
  costPerOz,
  formatMoney,
  mlToOz,
  pourCost,
  poursPerContainer,
} from '@/lib/costing';
import { track } from '@/lib/analytics';
import { DEFAULT_POUR_OZ, SAMPLE_BOTTLES, searchBottles, type SampleBottle } from '@/lib/sample-bottles';
import { Field, PricePanel, Stat, inputClass, parseNum, tryCost } from './ui';

const SIZES_ML = [300, 375, 720, 750, 1000, 1500, 1750, 1800];

function sizeLabel(ml: number): string {
  return ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`;
}

/** Spirits, wine and sake: cost of a pour from a bottle. */
export default function PourCalculator() {
  const first = SAMPLE_BOTTLES[0];
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SampleBottle>(first);
  const [bottleCost, setBottleCost] = useState(String(first.cost));
  const [sizeMl, setSizeMl] = useState(first.sizeMl);
  const [pourOz, setPourOz] = useState(String(DEFAULT_POUR_OZ[first.category]));
  const [wastePct, setWastePct] = useState('0');
  const [targetPct, setTargetPct] = useState(String(DEFAULT_TARGETS[first.category] * 100));
  const [sellPrice, setSellPrice] = useState('');

  function choose(bottle: SampleBottle) {
    setSelected(bottle);
    setBottleCost(String(bottle.cost));
    setSizeMl(bottle.sizeMl);
    setPourOz(String(DEFAULT_POUR_OZ[bottle.category]));
    setTargetPct(String(DEFAULT_TARGETS[bottle.category] * 100));
    setSellPrice('');
    track('bottle_selected', { bottle_id: bottle.id, bottle_type: bottle.type, category: bottle.category });
  }

  const cost = parseNum(bottleCost);
  const pour = parseNum(pourOz);
  const waste = (parseNum(wastePct) ?? 0) / 100;

  const bottleCostCheck = cost === null ? { error: null } : tryCost(() => costPerOz(cost, sizeMl));
  const perOz = cost === null ? null : tryCost(() => costPerOz(cost, sizeMl, waste));
  const perPour =
    perOz?.value != null && pour !== null ? tryCost(() => pourCost(perOz.value as number, pour)) : null;
  const pours = pour !== null ? tryCost(() => poursPerContainer(mlToOz(sizeMl), pour, waste)) : null;

  // Show one message for anything other than the bottle cost (that one shows under its own box).
  const otherError =
    (perOz?.error && perOz.error !== bottleCostCheck.error ? perOz.error : null) ??
    perPour?.error ??
    pours?.error ??
    null;

  const matches = searchBottles(query);

  return (
    <div className="grid gap-6 md:grid-cols-[260px_1fr]">
      <aside className="flex flex-col gap-3">
        <input
          className={inputClass}
          placeholder="Search bottles (e.g. tequila)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="spirit-search"
        />
        <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1 md:max-h-[420px]">
          {matches.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => choose(b)}
                data-testid="spirit-item"
                className={
                  'w-full rounded-md border px-3 py-2 text-left transition-colors ' +
                  (b.id === selected.id
                    ? 'border-brass bg-brass/10'
                    : 'border-transparent hover:border-line hover:bg-panel')
                }
              >
                <div className="text-sm text-cream">{b.name}</div>
                <div className="text-xs text-muted">
                  {b.type} · {sizeLabel(b.sizeMl)} · example {formatMoney(b.cost)}
                </div>
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted">No bottles match.</li>}
        </ul>
      </aside>

      <div className="flex flex-col gap-5">
        <div>
          <div className="text-xs uppercase tracking-wider text-brass">{selected.type}</div>
          <h2 className="font-serif text-3xl text-cream" data-testid="calc-spirit-name">
            {selected.name}
          </h2>
          <p className="mt-1 text-sm text-muted">The bottle price shown is an example. Type your own invoice price.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Bottle cost ($)" error={bottleCostCheck.error} errorTestId="bottle-cost-error">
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
          <Field label="Pour (oz)">
            <input
              className={inputClass}
              inputMode="decimal"
              value={pourOz}
              onChange={(e) => setPourOz(e.target.value)}
              data-testid="pour-oz-input"
            />
          </Field>
          <Field label="Waste %" hint="Spills, over-pours, comps">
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
        />
      </div>
    </div>
  );
}
