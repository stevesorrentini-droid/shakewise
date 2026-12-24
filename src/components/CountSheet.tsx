'use client';

import { useMemo, useState } from 'react';
import { formatMoney } from '@/lib/costing';
import {
  type BatchCountLine,
  type SaleLine,
  batchOnHand,
  countsLooseUnits,
  INVENTORY_CATEGORY_LABEL,
  lineFor,
  onHand,
  TENTHS,
  type CountLine,
} from '@/lib/inventory';
import { parseAmount } from '@/lib/parse';
import type { PriceItem } from '@/lib/price-list';
import { inputClass } from './ui';
import VoiceCount from './VoiceCount';
import type { VoiceItem, VoiceLine, VoiceTotal } from '@/lib/voice-count';
import { batchVoiceItem, draftBatchLines, type BatchEntry } from '@/lib/batch-count';
import { enterToNext } from '@/lib/enter-next';

/** What's typed for one bottle while counting. Kept as text so half-typed numbers aren't lost. */
export interface DraftEntry {
  full: string;
  partial: number;
  received: string;
  /** What scanned invoices said arrived, when Received was filled in from them. */
  invoiced?: number;
}

export interface CountDraft {
  /** yyyy-mm-dd */
  date: string;
  note: string;
  entries: Record<string, DraftEntry>;
  /** Set when an existing count is being corrected. */
  editingId?: string;
  /** Received was filled in from invoices dated after this (the count before this one) up to this count's date. */
  invoicedSince?: string;
  /** When it was last changed (ms), so this device's copy and the account's can be told apart. */
  changedAt?: number;
  /** POS sales added before this count was saved: they go on it when it's saved. */
  sales?: SaleLine[];
  /** Batches counted, by key (recipe:… or plan:…). */
  batches?: Record<string, BatchEntry>;
}

/** Where a count in progress stands in the account (autosave), for the line under the sheet. */
export type AutosaveState = { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'offline' } | { kind: 'idle' };

function autosaveText(state: AutosaveState): string {
  switch (state.kind) {
    case 'saving':
      return 'Saving to your account…';
    case 'saved':
      return `Saved to your account at ${new Date(state.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`;
    case 'offline':
      return "Couldn't reach your account, so it's kept on this phone for now and saves when you're back online.";
    default:
      return 'Saves to your account as you go.';
  }
}

export const emptyEntry = (): DraftEntry => ({ full: '', partial: 0, received: '' });

const small = 'w-full rounded-md border border-line bg-raised px-2 py-1.5 text-cream tabular-nums focus:border-brass focus:outline-none';

/** Count lines from the draft, for every bottle on the list (an uncounted bottle counts as zero). */
export function draftLines(items: PriceItem[], draft: CountDraft): CountLine[] {
  return items.map((item) => {
    const e = draft.entries[item.id] ?? emptyEntry();
    return {
      ...lineFor(item),
      full: Math.max(0, Math.floor(parseAmount(e.full) ?? 0)),
      partial: e.partial,
      received: Math.max(0, parseAmount(e.received) ?? 0),
    };
  });
}

function sizeLabel(item: PriceItem): string {
  if (item.format === 'keg') return 'keg';
  if (item.format === 'case') return `case of ${item.units_per_case ?? '?'} × ${Math.round(item.size_ml)} ml`;
  return `${Math.round(item.size_ml)} ml`;
}

/**
 * The count: walk the bar and enter each bottle. Full ones by number, the open one in tenths
 * (or loose cans for a case), plus anything delivered since the last count and the par level.
 */
export default function CountSheet({
  items,
  draft,
  onChange,
  onSavePar,
  onSave,
  onCancel,
  saving,
  error,
  voiceReader,
  saveLabel,
  autosave,
  onLeaveField,
  batches = [],
}: {
  items: PriceItem[];
  draft: CountDraft;
  onChange: (draft: CountDraft) => void;
  onSavePar: (item: PriceItem, par: number | null) => Promise<void>;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
  /** The demo reads a spoken count in the browser instead of with the AI. */
  voiceReader?: (transcript: string) => VoiceLine[];
  /** In the demo, Save asks for an email first. */
  saveLabel?: string;
  /** Signed in: the count saves to the account as it's typed. Absent (the demo): kept on this device. */
  autosave?: AutosaveState;
  /** A box was left (tapped or clicked away from): the moment to save. */
  onLeaveField?: () => void;
  /** Batches that can be counted (house-made recipes, batches from the Batches tab), blank. */
  batches?: BatchCountLine[];
}) {
  const [search, setSearch] = useState('');
  const [parErrors, setParErrors] = useState<Record<string, string>>({});
  const lines = useMemo(() => draftLines(items, draft), [items, draft]);
  const batchLines = useMemo(() => draftBatchLines(batches, draft.batches), [batches, draft.batches]);
  const total = lines.reduce((s, l) => s + onHand(l) * l.cost, 0) + batchLines.reduce((s, b) => s + batchOnHand(b) * b.cost, 0);
  const counted = Object.values(draft.entries).filter((e) => e.full !== '' || e.partial > 0).length;

  const shown = items.filter((i) => !search.trim() || `${i.name} ${i.type}`.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = (['spirit', 'wine', 'sake', 'beer'] as const)
    .map((category) => ({ category, items: shown.filter((i) => i.category === category) }))
    .filter((g) => g.items.length > 0);
  const shownBatches = batchLines.filter((b) => !search.trim() || `${b.name} ${b.detail} batch`.toLowerCase().includes(search.trim().toLowerCase()));

  function setEntry(id: string, patch: Partial<DraftEntry>) {
    onChange({ ...draft, entries: { ...draft.entries, [id]: { ...(draft.entries[id] ?? emptyEntry()), ...patch } } });
  }

  function setBatch(key: string, patch: Partial<BatchEntry>) {
    const now = draft.batches?.[key] ?? { full: '', partial: 0 };
    onChange({ ...draft, batches: { ...draft.batches, [key]: { ...now, ...patch } } });
  }

  function stepBatch(key: string, by: number) {
    const now = Math.max(0, Math.floor(parseAmount(draft.batches?.[key]?.full ?? '') ?? 0));
    setBatch(key, { full: String(Math.max(0, now + by)) });
  }

  const voiceItems: VoiceItem[] = useMemo(
    () => [
      ...items.map((i) => ({
        id: i.id,
        name: i.name,
        type: i.type,
        format: (i.format ?? 'bottle') as VoiceItem['format'],
        sizeMl: i.size_ml,
        unitsPerCase: i.units_per_case ?? null,
      })),
      ...batches.map(batchVoiceItem),
    ],
    [items, batches],
  );

  /** A voice count replaces the full and open amounts of the bottles and batches it heard; Received and par stay. */
  function applyVoice(totals: VoiceTotal[]) {
    const entries = { ...draft.entries };
    const counted = { ...draft.batches };
    const batchKeys = new Set(batches.map((b) => b.key));
    for (const t of totals) {
      if (batchKeys.has(t.itemId)) counted[t.itemId] = { full: String(t.full), partial: t.partial };
      else entries[t.itemId] = { ...(entries[t.itemId] ?? emptyEntry()), full: String(t.full), partial: t.partial };
    }
    onChange({ ...draft, entries, batches: counted });
  }

  function step(id: string, by: number) {
    const now = Math.max(0, Math.floor(parseAmount(draft.entries[id]?.full ?? '') ?? 0));
    setEntry(id, { full: String(Math.max(0, now + by)) });
  }

  async function savePar(item: PriceItem, text: string) {
    const value = text.trim() === '' ? null : parseAmount(text);
    if (value !== null && (value < 0 || !Number.isFinite(value))) {
      setParErrors((p) => ({ ...p, [item.id]: 'Enter a number, like 3.' }));
      return;
    }
    if ((item.par ?? null) === value) return;
    try {
      await onSavePar(item, value);
      setParErrors((p) => {
        const next = { ...p };
        delete next[item.id];
        return next;
      });
    } catch (e) {
      setParErrors((p) => ({ ...p, [item.id]: e instanceof Error ? e.message : 'Could not save the par.' }));
    }
  }

  return (
    <section
      className="flex flex-col gap-5"
      data-testid="count-sheet"
      onKeyDown={enterToNext}
      onBlur={(e) => {
        // Leaving one box for another inside the sheet saves too, so nothing waits on the Save button.
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) onLeaveField?.();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Count date
          <input
            type="date"
            className={inputClass + ' w-auto'}
            value={draft.date}
            onChange={(e) => onChange({ ...draft, date: e.target.value })}
            data-testid="count-date"
          />
        </label>
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
          Find a bottle
          <input
            type="search"
            enterKeyHint="search"
            className={inputClass}
            placeholder="e.g. tequila"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="count-search"
          />
        </label>
      </div>

      <VoiceCount items={voiceItems} onApply={applyVoice} readLocally={voiceReader} />

      <p className="text-sm text-muted">
        Full bottles (or kegs, or cases), then how much of the open one is left. Uncounted bottles save as zero.{' '}
        {autosave
          ? 'Your count saves to your account as you go, so you can close the page or pick it up on another phone. Tap Save count when you’re done to add it to your counts.'
          : 'Your count is kept on this device until you save it.'}
      </p>
      {(draft.sales?.length ?? 0) > 0 && (
        <p className="rounded-lg border border-line px-3 py-2 text-sm text-cream" data-testid="count-sales-note">
          {draft.sales!.length} {draft.sales!.length === 1 ? 'drink' : 'drinks'} from your POS sales go on this count when you save it.
        </p>
      )}
      {draft.invoicedSince && Object.values(draft.entries).some((e) => e.invoiced) && (
        <p className="rounded-lg border border-line px-3 py-2 text-sm text-cream" data-testid="count-invoiced-note">
          Received is filled in from your invoices dated after your last count (
          {new Date(draft.invoicedSince).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}) up to this count&apos;s date.
          Change the date and it follows. Change any that are wrong.
        </p>
      )}

      {groups.map((g) => (
        <div key={g.category} className="flex flex-col gap-2">
          <h3 className="text-[11px] uppercase tracking-[0.2em] text-brass">{INVENTORY_CATEGORY_LABEL[g.category]}</h3>
          {g.items.map((item) => {
            const e = draft.entries[item.id] ?? emptyEntry();
            const line = lines.find((l) => l.itemId === item.id)!;
            const loose = countsLooseUnits(line);
            return (
              <div key={item.id} className="rounded-xl border border-line bg-panel p-3" data-testid="count-row" data-item={item.name}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-cream">
                    {item.name}{' '}
                    <span className="text-xs text-muted">
                      {[item.type, sizeLabel(item)].filter(Boolean).join(' · ')} · {formatMoney(item.cost)}
                    </span>
                  </p>
                  <p className="shrink-0 text-sm tabular-nums text-muted" data-testid="count-row-value">
                    {formatMoney(onHand(line) * line.cost)}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr]">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Full
                    <div className="flex">
                      <button
                        type="button"
                        onClick={() => step(item.id, -1)}
                        className="rounded-l-md border border-line px-3 text-cream"
                        aria-label={`One fewer ${item.name}`}
                      >
                        −
                      </button>
                      <input
                        className="w-full min-w-0 border-y border-line bg-raised px-2 py-1.5 text-center tabular-nums text-cream focus:border-brass focus:outline-none"
                        inputMode="numeric"
                        placeholder="0"
                        value={e.full}
                        onChange={(ev) => setEntry(item.id, { full: ev.target.value.replace(/[^\d]/g, '') })}
                        aria-label={`${item.name} full`}
                        data-testid="count-full"
                        enterKeyHint="next"
                        data-enter-next="full"
                      />
                      <button
                        type="button"
                        onClick={() => step(item.id, 1)}
                        className="rounded-r-md border border-line px-3 text-cream"
                        aria-label={`One more ${item.name}`}
                        data-testid="count-full-plus"
                      >
                        +
                      </button>
                    </div>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    {loose ? 'Loose cans' : 'Open one'}
                    {loose ? (
                      <input
                        className={small}
                        inputMode="numeric"
                        placeholder="0"
                        value={e.partial ? String(e.partial) : ''}
                        onChange={(ev) => setEntry(item.id, { partial: Math.min(Number(ev.target.value.replace(/[^\d]/g, '')) || 0, (item.units_per_case ?? 1) - 1) })}
                        aria-label={`${item.name} loose cans`}
                        data-testid="count-partial"
                        enterKeyHint="next"
                        data-enter-next="loose"
                      />
                    ) : (
                      <select
                        className={small}
                        value={String(e.partial)}
                        onChange={(ev) => setEntry(item.id, { partial: Number(ev.target.value) })}
                        aria-label={`${item.name} open bottle`}
                        data-testid="count-partial"
                      >
                        {TENTHS.map((t) => (
                          <option key={t} value={String(t)}>
                            {t === 0 ? 'None' : `${t * 10}/10`}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Received
                    <input
                      className={small}
                      inputMode="decimal"
                      placeholder="0"
                      value={e.received}
                      onChange={(ev) => setEntry(item.id, { received: ev.target.value.replace(/[^\d.]/g, ''), invoiced: undefined })}
                      aria-label={`${item.name} received since last count`}
                      data-testid="count-received"
                      enterKeyHint="next"
                      data-enter-next="received"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Par
                    <input
                      className={small}
                      inputMode="decimal"
                      placeholder="—"
                      defaultValue={item.par == null ? '' : String(item.par)}
                      onBlur={(ev) => void savePar(item, ev.target.value)}
                      aria-label={`${item.name} par`}
                      data-testid="count-par"
                      enterKeyHint="next"
                      data-enter-next="par"
                    />
                  </label>
                </div>
                {parErrors[item.id] && (
                  <p className="mt-1 text-xs text-bad" data-testid="count-par-error">
                    {parErrors[item.id]}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {shownBatches.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="count-batches">
          <h3 className="text-[11px] uppercase tracking-[0.2em] text-brass">Batches</h3>
          <p className="text-xs text-muted">
            Syrups, infusions and batched cocktails: whole batches (or containers), then how much of the open one is left. The
            liquor in them counts as still on hand.
          </p>
          {shownBatches.map((b) => {
            const e = draft.batches?.[b.key] ?? { full: '', partial: 0 };
            return (
              <div key={b.key} className="rounded-xl border border-line bg-panel p-3" data-testid="count-batch-row" data-batch={b.name}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-cream">
                    {b.name}{' '}
                    <span className="text-xs text-muted">
                      {b.detail} · {b.cost > 0 ? `${formatMoney(b.cost)} a batch` : 'no cost yet'}
                    </span>
                  </p>
                  <p className="shrink-0 text-sm tabular-nums text-muted" data-testid="count-batch-value">
                    {formatMoney(batchOnHand(b) * b.cost)}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_2fr]">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Full
                    <div className="flex">
                      <button
                        type="button"
                        onClick={() => stepBatch(b.key, -1)}
                        className="rounded-l-md border border-line px-3 text-cream"
                        aria-label={`One fewer ${b.name}`}
                      >
                        −
                      </button>
                      <input
                        className="w-full min-w-0 border-y border-line bg-raised px-2 py-1.5 text-center tabular-nums text-cream focus:border-brass focus:outline-none"
                        inputMode="numeric"
                        placeholder="0"
                        value={e.full}
                        onChange={(ev) => setBatch(b.key, { full: ev.target.value.replace(/[^\d]/g, '') })}
                        aria-label={`${b.name} full`}
                        data-testid="count-batch-full"
                        enterKeyHint="next"
                        data-enter-next="full"
                      />
                      <button
                        type="button"
                        onClick={() => stepBatch(b.key, 1)}
                        className="rounded-r-md border border-line px-3 text-cream"
                        aria-label={`One more ${b.name}`}
                        data-testid="count-batch-plus"
                      >
                        +
                      </button>
                    </div>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Open one
                    <select
                      className={small}
                      value={String(e.partial)}
                      onChange={(ev) => setBatch(b.key, { partial: Number(ev.target.value) })}
                      aria-label={`${b.name} open batch`}
                      data-testid="count-batch-partial"
                    >
                      {TENTHS.map((t) => (
                        <option key={t} value={String(t)}>
                          {t === 0 ? 'None' : `${t * 10}/10`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <label className="flex flex-col gap-1 text-xs text-muted">
        Note (optional)
        <input
          className={inputClass}
          maxLength={500}
          placeholder="e.g. Sunday close, counted by Sam"
          value={draft.note}
          onChange={(e) => onChange({ ...draft, note: e.target.value })}
          data-testid="count-note"
        />
      </label>

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-ink/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <div className="flex flex-col">
          <p className="text-sm text-muted">
            {counted} of {items.length} counted · <span className="text-cream" data-testid="count-total">{formatMoney(total)}</span> on hand
          </p>
          {autosave && (
            <p className={'text-xs ' + (autosave.kind === 'offline' ? 'text-warn' : 'text-muted')} data-testid="count-autosave" aria-live="polite">
              {autosaveText(autosave)}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-muted hover:text-cream" data-testid="count-cancel">
            {draft.editingId ? 'Cancel' : 'Discard'}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving || !draft.date}
            className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
            data-testid="count-save"
          >
            {saving ? 'Saving…' : draft.editingId ? 'Save changes' : (saveLabel ?? 'Save count')}
          </button>
        </div>
        {error && (
          <p className="w-full text-sm text-bad" data-testid="count-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
