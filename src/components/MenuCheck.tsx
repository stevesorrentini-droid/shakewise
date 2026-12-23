'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import { track } from '@/lib/analytics';
import { exampleOldFashioned, withoutExample } from '@/lib/cocktails';
import { batchCosts, isBatch } from '@/lib/batches';
import { formatMoney, formatPct, formatPctVsTarget, formatTarget } from '@/lib/costing';
import {
  COCKTAIL_MENUS,
  MENU_LISTS,
  cocktailLine,
  linesOn,
  pourOf,
  priceItemLine,
  soldByTheUnit,
  sortLines,
  summarize,
  type MenuLine,
  type MenuList,
  type MenuStatus,
} from '@/lib/menu-check';
import type { CocktailMenu } from '@/lib/cocktails';
import { inputClass } from './ui';
import { parseAmount } from '@/lib/parse';
import { useCocktailStore } from './useCocktailStore';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';
import MenuReportButton from './MenuReportButton';
import ExportButtons from './ExportButtons';
import { menuReport } from '@/lib/export-report';

type Filter = 'all' | 'over' | 'no_price';

const STATUS_BADGE: Record<MenuStatus, { text: string; className: string }> = {
  over: { text: 'Over target', className: 'border-bad/50 text-bad' },
  on: { text: 'On target', className: 'border-good/50 text-good' },
  no_price: { text: 'Needs a menu price', className: 'border-warn/50 text-warn' },
  no_cost: { text: 'Missing a cost', className: 'border-line text-muted' },
};

const fieldClass = inputClass.replace('w-full ', '');

/** What to say when a list has nothing on it yet. */
const EMPTY_LIST: Record<MenuList, string> = {
  full: 'Nothing here yet.',
  signature: 'No signature cocktails yet. New cocktails start here; move one with "On the menu as".',
  wine: 'No wine or sake saved yet. Add bottles on the Wine and Sake tabs, then price them here.',
  beer: 'No beer saved yet. Add kegs, bottles or cases on the Beer tab, then price them here.',
  na: 'Nothing on the N/A list yet. Set a cocktail to "N/A (mocktail)", or tick Non-alcoholic on an N/A beer, wine or spirit.',
};

/** A number box that saves when you leave it or press Enter (not on every keystroke). */
function NumberField(props: {
  value: number | null;
  label: string;
  placeholder: string;
  prefix?: string;
  suffix?: string;
  testId: string;
  onCommit: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState(props.value === null ? '' : String(props.value));

  function commit() {
    const t = draft.trim();
    const next = t === '' ? null : parseAmount(t);
    if (t !== '' && (next === null || next < 0)) {
      setDraft(props.value === null ? '' : String(props.value));
      return;
    }
    if (next !== props.value) props.onCommit(next);
  }

  return (
    <div className="flex items-center gap-1.5">
      {props.prefix && <span className="text-muted">{props.prefix}</span>}
      <input
        className={fieldClass + ' w-full min-w-0 py-1.5'}
        inputMode="decimal"
        placeholder={props.placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        aria-label={props.label}
        data-testid={props.testId}
      />
      {props.suffix && <span className="text-muted">{props.suffix}</span>}
    </div>
  );
}

function Stat({ label, value, hint, tone, testId }: { label: string; value: string; hint?: string; tone?: string; testId: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-4">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className={'mt-1 text-2xl font-semibold tabular-nums ' + (tone ?? 'text-cream')} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/**
 * Menu check-up: every cocktail and every saved bottle with a menu price, worst cost % first,
 * with the price that brings each one back to target.
 */
export default function MenuCheck() {
  const priceList = usePriceList();
  const store = useCocktailStore();
  // Staff read Menu check-up; only an owner or a Manager changes prices from it.
  const canEdit = useCanEdit();
  const [fallback] = useState(exampleOldFashioned);
  const cocktails = useMemo(
    () => (store.cocktails.length > 0 ? withoutExample(store.cocktails) : [fallback]),
    [store.cocktails, fallback],
  );
  const [filter, setFilter] = useState<Filter>('all');
  const [list, setList] = useState<MenuList>('full');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const byId = useMemo(() => new Map(priceList.items.map((i) => [i.id, i])), [priceList.items]);
  const batches = useMemo(() => batchCosts(cocktails, byId), [cocktails, byId]);
  const lines = useMemo(
    () =>
      sortLines([
        // House-made recipes are made, not sold: only the drinks that use them are on the menu.
        ...cocktails.filter((c) => !isBatch(c)).map((c) => cocktailLine(c, byId, batches)),
        ...priceList.items.map(priceItemLine),
      ]),
    [cocktails, byId, batches, priceList.items],
  );
  const onList = linesOn(lines, list);
  const summary = summarize(onList);
  const shown = onList.filter((l) => filter === 'all' || l.status === filter);
  const listLabel = MENU_LISTS.find((m) => m.key === list)?.label ?? 'Full menu';

  function pickList(next: MenuList) {
    setList(next);
    setFilter('all');
    track('menu_list_viewed', { list: next, drinks: linesOn(lines, next).length });
  }

  function setError(key: string, text: string | null) {
    setErrors((prev) => {
      const next = { ...prev };
      if (text) next[key] = text;
      else delete next[key];
      return next;
    });
  }

  async function saveLine(
    line: MenuLine,
    patch: { menuPrice?: number | null; pourOz?: number | null; menuSection?: CocktailMenu; nonAlcoholic?: boolean },
  ) {
    if (line.source === 'cocktail') {
      if (patch.menuPrice === undefined && patch.menuSection === undefined) return;
      store.commit(
        cocktails.map((c) =>
          c.id !== line.id
            ? c
            : {
                ...c,
                ...(patch.menuPrice !== undefined ? { sellPrice: patch.menuPrice === null ? '' : String(patch.menuPrice) } : {}),
                ...(patch.menuSection !== undefined ? { menuSection: patch.menuSection } : {}),
              },
        ),
        { saved: line.id },
      );
      return;
    }
    const item = byId.get(line.id);
    if (!item) return;
    try {
      await priceList.save({
        ...item,
        ...(patch.menuPrice !== undefined ? { menu_price: patch.menuPrice } : {}),
        ...(patch.pourOz !== undefined ? { pour_oz: patch.pourOz } : {}),
        ...(patch.nonAlcoholic !== undefined ? { non_alcoholic: patch.nonAlcoholic } : {}),
      });
      setError(line.key, null);
    } catch (e) {
      setError(line.key, e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  }

  function setMenuPrice(line: MenuLine, value: number | null) {
    track('menu_price_set', { source: line.source, how: 'typed' });
    void saveLine(line, { menuPrice: value });
  }

  function applySuggested(line: MenuLine) {
    if (line.suggested === null) return;
    track('suggested_price_used', { calculator: 'menu', suggested_price: line.suggested, target_pct: line.target * 100 });
    track('menu_price_set', { source: line.source, how: 'suggested' });
    void saveLine(line, { menuPrice: line.suggested });
  }

  function setMenuSection(line: MenuLine, section: CocktailMenu) {
    track('menu_section_set', { section });
    void saveLine(line, { menuSection: section });
  }

  function setNonAlcoholic(line: MenuLine, on: boolean) {
    track('menu_non_alcoholic_set', { on, category: line.kind });
    void saveLine(line, { nonAlcoholic: on });
  }

  const chips: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: summary.total },
    { key: 'over', label: 'Over target', count: summary.over },
    { key: 'no_price', label: 'Needs a menu price', count: summary.needsPrice },
  ];

  return (
    <section className="flex flex-col gap-6" data-testid="menu-check">
      <div>
        <h2 className="font-serif text-3xl text-cream">Menu check-up</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Every drink on your menu, worst cost % first. Type what you charge; anything over target shows the price that
          fixes it. Look at the full menu, or one list at a time.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Menu lists" data-testid="menu-lists">
        {MENU_LISTS.map((m) => {
          const count = linesOn(lines, m.key).length;
          const on = list === m.key;
          return (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => pickList(m.key)}
              className={
                'rounded-lg border px-3 py-1.5 text-sm ' +
                (on ? 'border-brass bg-brass/15 text-cream' : 'border-line text-muted hover:text-cream')
              }
              data-testid={`menu-list-${m.key}`}
            >
              {m.label} <span className="tabular-nums text-muted">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Over target"
          value={`${summary.over} of ${summary.checked}`}
          tone={summary.over > 0 ? 'text-bad' : 'text-good'}
          hint="drinks with a menu price"
          testId="menu-over-count"
        />
        <Stat
          label="Overall cost %"
          value={summary.overallPct === null ? '—' : formatPct(summary.overallPct)}
          hint="one of each drink sold"
          testId="menu-overall-pct"
        />
        <Stat
          label="Needs a price"
          value={String(summary.needsPrice)}
          tone={summary.needsPrice > 0 ? 'text-warn' : 'text-cream'}
          hint="add what you charge"
          testId="menu-needs-price"
        />
        <Stat
          label="Repricing adds"
          value={`+${formatMoney(summary.gainPerRound)}`}
          tone={summary.gainPerRound > 0 ? 'text-good' : 'text-cream'}
          hint="per round of the over-target drinks"
          testId="menu-gain"
        />
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <MenuReportButton lines={onList} />
        {onList.length > 0 && <ExportButtons what="menu" build={() => menuReport(onList, new Date(), '', list)} />}
      </div>

      {priceList.items.length === 0 && (
        <p className="text-sm text-muted" data-testid="menu-add-bottles-note">
          Save bottles on the Spirits, Wine, Sake and Beer tabs, then add their menu prices here.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setFilter(c.key)}
            className={
              'rounded-full border px-3 py-1 text-sm ' +
              (filter === c.key ? 'border-brass bg-brass text-ink' : 'border-line text-muted hover:text-cream')
            }
            data-testid={`menu-filter-${c.key}`}
          >
            {c.label} · {c.count}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-line p-6 text-sm text-muted" data-testid="menu-empty">
          {filter === 'over' ? `Nothing over target on the ${listLabel.toLowerCase()}. Nice work.` : filter === 'all' ? EMPTY_LIST[list] : 'Nothing here yet.'}
        </p>
      ) : (
        // Staff see the prices; only an owner or a Manager changes them.
        <fieldset disabled={!canEdit} className="contents">
        <ul className="flex flex-col gap-3">
          {shown.map((line) => {
            const badge = STATUS_BADGE[line.status];
            const item = line.source === 'price_list' ? byId.get(line.id) : undefined;
            return (
              <li
                key={line.key}
                className="rounded-xl border border-line bg-panel p-4"
                data-testid="menu-line"
                data-status={line.status}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-cream" data-testid="menu-line-name">
                      {line.name}
                    </p>
                    <p className="text-xs text-muted">{line.detail}</p>
                  </div>
                  <span className={'rounded-full border px-2.5 py-0.5 text-xs ' + badge.className} data-testid="menu-line-status">
                    {badge.text}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-muted">Cost</p>
                    <p className="mt-1 tabular-nums text-cream" data-testid="menu-line-cost">
                      {line.cost === null ? '—' : formatMoney(line.cost)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Menu price</p>
                    <div className="mt-1">
                      <NumberField
                        key={`${line.key}-${line.menuPrice}`}
                        value={line.menuPrice}
                        label={`${line.name} menu price`}
                        placeholder="e.g. 12"
                        prefix="$"
                        testId="menu-line-price"
                        onCommit={(v) => setMenuPrice(line, v)}
                      />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted" data-testid="menu-line-target">
                      Cost % (target {formatTarget(line.target)}
                      {line.targetDefaulted ? ', default' : ''})
                    </p>
                    <p
                      className={'mt-1 tabular-nums ' + (line.status === 'over' ? 'text-bad' : 'text-cream')}
                      data-testid="menu-line-pct"
                    >
                      {line.pct === null ? '—' : formatPctVsTarget(line.pct, line.target)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Price for target</p>
                    {line.suggested === null ? (
                      <p className="mt-1 text-muted">—</p>
                    ) : line.status === 'on' ? (
                      <p className="mt-1 tabular-nums text-muted">{formatMoney(line.suggested)}</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => applySuggested(line)}
                        className="mt-1 rounded-md bg-brass px-2.5 py-1 text-sm font-medium text-ink"
                        data-testid="menu-line-use-suggested"
                      >
                        Use {formatMoney(line.suggested)}
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
                  {item && !soldByTheUnit(item) && (
                    <div className="flex items-center gap-2">
                      <span>Pour</span>
                      <div className="w-24">
                        <NumberField
                          key={`${line.key}-pour-${item.pour_oz ?? ''}`}
                          value={pourOf(item)}
                          label={`${line.name} pour size`}
                          placeholder="1.5"
                          suffix="oz"
                          testId="menu-line-pour"
                          onCommit={(v) => void saveLine(line, { pourOz: v })}
                        />
                      </div>
                    </div>
                  )}
                  {line.source === 'cocktail' && (
                    <label className="flex items-center gap-2">
                      On the menu as
                      <select
                        className={fieldClass + ' py-1 text-xs'}
                        value={line.menuSection ?? 'signature'}
                        onChange={(e) => setMenuSection(line, e.target.value as CocktailMenu)}
                        aria-label={`${line.name}: which menu`}
                        data-testid="menu-line-section"
                      >
                        {COCKTAIL_MENUS.map((m) => (
                          <option key={m.key} value={m.key}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {item && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={line.nonAlcoholic === true}
                        onChange={(e) => setNonAlcoholic(line, e.target.checked)}
                        className="h-4 w-4 accent-[#c2a061]"
                        data-testid="menu-line-na"
                      />
                      Non-alcoholic (N/A list)
                    </label>
                  )}
                </div>
                {line.status === 'over' && line.gain !== null && (
                  <p className="mt-2 text-xs text-good" data-testid="menu-line-gain">
                    +{formatMoney(line.gain)} per sale at {formatMoney(line.suggested as number)}
                  </p>
                )}
                {line.targetDefaulted && (
                  <p className="mt-2 text-xs text-warn" data-testid="menu-line-target-note">
                    This cocktail&apos;s target cost % isn&apos;t set to 1–99%, so the {formatTarget(line.target)} default is
                    used. Fix it on the Cocktails tab.
                  </p>
                )}
                {line.status === 'no_cost' && (
                  <p className="mt-2 text-xs text-muted">Finish this cocktail&apos;s ingredients on the Cocktails tab.</p>
                )}
                {errors[line.key] && (
                  <p className="mt-2 text-xs text-bad" data-testid="menu-line-error">
                    {errors[line.key]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        </fieldset>
      )}
    </section>
  );
}
