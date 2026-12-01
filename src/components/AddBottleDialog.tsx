'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '@/lib/costing';
import {
  BEER_UNIT_SIZES,
  BOTTLE_SIZES_ML,
  CATEGORY_LABELS,
  KEG_OPTIONS,
  SUGGESTED_TYPES,
  sizeLabel,
} from '@/lib/bottle-types';
import { unitPriceOf, type PriceCategory, type PriceFormat, type PriceItem } from '@/lib/price-list';
import { Field, inputClass, parseNum } from './ui';
import { amountProblem } from '@/lib/parse';
import { usePriceList } from './usePriceList';

const OTHER = '__other';
const CATEGORIES: PriceCategory[] = ['spirit', 'wine', 'sake', 'beer'];
const DEFAULT_SIZE: Record<PriceCategory, number> = { spirit: 750, wine: 750, sake: 720, beer: 355 };

/**
 * "Add a bottle": pick spirits, wine, sake or beer, then the type, then name, size and cost.
 * Beer can be a draft keg or a case of bottles/cans.
 */
export default function AddBottleDialog({
  initialCategory,
  onClose,
  onSaved,
}: {
  initialCategory: PriceCategory;
  onClose: () => void;
  onSaved: (item: PriceItem) => void;
}) {
  const priceList = usePriceList();
  const [category, setCategory] = useState<PriceCategory>(initialCategory);
  const [typeChoice, setTypeChoice] = useState(SUGGESTED_TYPES[initialCategory][0]);
  const [customType, setCustomType] = useState('');
  const [name, setName] = useState('');
  const [sizeChoice, setSizeChoice] = useState<string>(String(DEFAULT_SIZE[initialCategory]));
  const [customSize, setCustomSize] = useState('');
  const [beerFormat, setBeerFormat] = useState<'keg' | 'case'>('case');
  const [kegKey, setKegKey] = useState<string>(KEG_OPTIONS[0].key);
  const [unitsPerCase, setUnitsPerCase] = useState('24');
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Suggested types, plus any the venue already uses in this category.
  const ownTypes = priceList.items.filter((i) => i.category === category).map((i) => i.type);
  const types = [...new Set([...SUGGESTED_TYPES[category], ...ownTypes.filter(Boolean)])];

  function pickCategory(next: PriceCategory) {
    setCategory(next);
    setTypeChoice(SUGGESTED_TYPES[next][0]);
    setCustomType('');
    setSizeChoice(String(DEFAULT_SIZE[next]));
    setError(null);
  }

  const format: PriceFormat = category === 'beer' ? beerFormat : 'bottle';
  const type = typeChoice === OTHER ? customType : typeChoice;
  const sizeMl =
    format === 'keg'
      ? (KEG_OPTIONS.find((k) => k.key === kegKey)?.ml ?? KEG_OPTIONS[0].ml)
      : sizeChoice === OTHER
        ? parseNum(customSize)
        : Number(sizeChoice);
  const costNum = parseNum(cost);
  const units = format === 'case' ? parseNum(unitsPerCase) : null;
  const perUnit =
    format === 'case' && costNum !== null && units
      ? unitPriceOf({ format, cost: costNum, size_ml: sizeMl ?? 0, units_per_case: units }).cost
      : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (typeChoice === OTHER && customType.trim() === '') {
      setError('Type a name for the new type, e.g. "Amaro".');
      return;
    }
    if (sizeMl === null) {
      setError('Enter the size in ml.');
      return;
    }
    if (costNum === null) {
      setError(format === 'keg' ? 'Enter the keg cost.' : format === 'case' ? 'Enter the case cost.' : 'Enter the bottle cost.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await priceList.save({
        name,
        category,
        type,
        format,
        size_ml: sizeMl,
        cost: costNum,
        units_per_case: units,
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Try again.');
      setSaving(false);
    }
  }

  const chip = (active: boolean) =>
    'rounded-full border px-4 py-1.5 text-sm transition-colors ' +
    (active ? 'border-brass bg-brass text-ink' : 'border-line text-muted hover:border-brass hover:text-cream');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/80 p-4 sm:items-center" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-bottle-title"
        noValidate
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-panel p-6"
        data-testid="add-bottle-dialog"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="add-bottle-title" className="font-serif text-2xl text-cream">
            Add to your price list
          </h2>
          <button type="button" onClick={onClose} className="-m-2 p-2 text-muted hover:text-cream" aria-label="Close" data-testid="add-cancel">
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm text-muted">What is it?</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                className={chip(category === c)}
                onClick={() => pickCategory(c)}
                aria-pressed={category === c}
                data-testid={`add-category-${c}`}
              >
                {CATEGORY_LABELS[c]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select
              className={inputClass}
              value={typeChoice}
              onChange={(e) => setTypeChoice(e.target.value)}
              data-testid="add-type-select"
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value={OTHER}>Other (type your own)</option>
            </select>
          </Field>
          {typeChoice === OTHER && (
            <Field label="New type">
              <input
                className={inputClass}
                placeholder="e.g. Amaro"
                value={customType}
                maxLength={60}
                onChange={(e) => setCustomType(e.target.value)}
                data-testid="add-type-custom"
                autoFocus
              />
            </Field>
          )}
        </div>

        <Field label="Name">
          <input
            className={inputClass}
            placeholder={category === 'beer' ? 'e.g. Cigar City Jai Alai' : 'e.g. Old Forester 1920'}
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            data-testid="add-name"
          />
        </Field>

        {category === 'beer' && (
          <div className="flex flex-col gap-2">
            <span className="text-sm text-muted">How do you buy it?</span>
            <div className="flex gap-2" role="group" aria-label="Beer format">
              <button type="button" className={chip(beerFormat === 'keg')} onClick={() => setBeerFormat('keg')} data-testid="add-beer-keg">
                Draft keg
              </button>
              <button type="button" className={chip(beerFormat === 'case')} onClick={() => setBeerFormat('case')} data-testid="add-beer-case">
                Case of bottles or cans
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {format === 'keg' ? (
            <Field label="Keg size">
              <select className={inputClass} value={kegKey} onChange={(e) => setKegKey(e.target.value)} data-testid="add-keg-size">
                {KEG_OPTIONS.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label={format === 'case' ? 'Bottle or can size' : 'Bottle size'}>
              <select
                className={inputClass}
                value={sizeChoice}
                onChange={(e) => setSizeChoice(e.target.value)}
                data-testid="add-size-select"
              >
                {format === 'case'
                  ? BEER_UNIT_SIZES.map((u) => (
                      <option key={u.ml} value={u.ml}>
                        {u.label}
                      </option>
                    ))
                  : BOTTLE_SIZES_ML.map((ml) => (
                      <option key={ml} value={ml}>
                        {sizeLabel(ml)}
                      </option>
                    ))}
                <option value={OTHER}>Other size…</option>
              </select>
            </Field>
          )}
          {format !== 'keg' && sizeChoice === OTHER && (
            <Field label="Size in ml" error={amountProblem(customSize)}>
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="e.g. 700"
                value={customSize}
                onChange={(e) => setCustomSize(e.target.value)}
                data-testid="add-size-custom"
              />
            </Field>
          )}
          {format === 'case' && (
            <Field label="Bottles or cans per case" error={amountProblem(unitsPerCase)}>
              <input
                className={inputClass}
                inputMode="numeric"
                value={unitsPerCase}
                onChange={(e) => setUnitsPerCase(e.target.value)}
                data-testid="add-units"
              />
            </Field>
          )}
          <Field
            label={format === 'keg' ? 'Keg cost ($)' : format === 'case' ? 'Case cost ($)' : 'Bottle cost ($)'}
            hint={perUnit !== null ? `${formatMoney(perUnit)} per bottle or can` : 'From your invoice'}
            error={amountProblem(cost)}
          >
            <input
              className={inputClass}
              inputMode="decimal"
              placeholder={format === 'keg' ? '180' : format === 'case' ? '36' : '28'}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              data-testid="add-cost"
            />
          </Field>
        </div>

        {error && (
          <p className="text-sm text-bad" data-testid="add-error">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-line px-4 py-2 text-sm text-muted hover:text-cream">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-brass px-5 py-2 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="add-save"
          >
            {saving ? 'Saving…' : `Add to ${CATEGORY_LABELS[category]}`}
          </button>
        </div>
      </form>
    </div>
  );
}
