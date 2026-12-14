'use client';

import { useEffect, useMemo, useState } from 'react';
import { track } from '@/lib/analytics';
import { formatMoney } from '@/lib/costing';
import { INVENTORY_CATEGORY_LABEL } from '@/lib/inventory';
import { parseAmount } from '@/lib/parse';
import type { PriceCategory } from '@/lib/price-list';
import { getSupabase } from '@/lib/supabase';
import { dayOf, historyBucket, historyLabel, HISTORY_GRAINS, type HistoryGrain } from '@/lib/upload-history';
import {
  deleteWaste,
  listWaste,
  loggedAtFor,
  logWaste,
  wasteAmountText,
  wasteByReason,
  wasteInputUnit,
  wasteReasonLabel,
  wasteValue,
  WASTE_REASONS,
  type WasteEntry,
  type WasteReason,
} from '@/lib/waste';
import { usePriceList } from './usePriceList';
import { useCanEdit } from './VenueProvider';

const CATEGORIES: PriceCategory[] = ['spirit', 'wine', 'sake', 'beer'];
const PAGE = 12;

/**
 * The Waste log: bottles that left the bar without being sold. A manager gives a bottle to the
 * kitchen, a bartender drops one: log it here and it comes out of the next count's unaccounted gap.
 * `onChanged` tells the counts to load it again.
 */
export default function WasteLog({ userId, venueId, onChanged }: { userId: string; venueId: string; onChanged?: () => void }) {
  const canEdit = useCanEdit();
  const { items, loading } = usePriceList();
  const [entries, setEntries] = useState<WasteEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  // The form
  const [itemId, setItemId] = useState('');
  const [amount, setAmount] = useState('1');
  const [reason, setReason] = useState<WasteReason>('kitchen');
  const [note, setNote] = useState('');
  const [day, setDay] = useState(() => dayOf());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // The list
  const [grain, setGrain] = useState<HistoryGrain>('month');
  const [shown, setShown] = useState(PAGE);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || loading) return;
    let cancelled = false;
    listWaste(db, venueId, items)
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
        setLoadError(null);
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : 'Could not load the waste log.'));
    return () => {
      cancelled = true;
    };
  }, [venueId, items, loading, reload]);

  const item = items.find((i) => i.id === itemId);
  const unit = item ? wasteInputUnit(item) : null;
  const typed = parseAmount(amount);
  const buyUnits = unit && typed !== null && typed > 0 ? typed / unit.perBuyUnit : null;
  const preview = item && buyUnits !== null ? buyUnits * item.cost : null;

  const byCategory = useMemo(
    () =>
      CATEGORIES.map((c) => ({ c, list: items.filter((i) => i.category === c).sort((a, b) => a.name.localeCompare(b.name)) })).filter((g) => g.list.length),
    [items],
  );

  const buckets = useMemo(() => {
    const map = new Map<string, { key: string; label: string; entries: WasteEntry[]; value: number }>();
    for (const e of entries ?? []) {
      const key = historyBucket(dayOf(new Date(e.loggedAt)), grain);
      let b = map.get(key);
      if (!b) map.set(key, (b = { key, label: historyLabel(key), entries: [], value: 0 }));
      b.entries.push(e);
      b.value = Math.round((b.value + wasteValue(e)) * 100) / 100;
    }
    return [...map.values()].sort((a, b) => b.key.replace(/^W/, '').localeCompare(a.key.replace(/^W/, '')));
  }, [entries, grain]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(null);
    if (!item) return setFormError('Pick the bottle.');
    if (buyUnits === null) return setFormError(`How many ${unit?.plural ?? 'bottles'}? Use a number above 0 (half a bottle is 0.5).`);
    if (buyUnits > 10000) return setFormError('That’s more than a waste log takes in one entry.');
    if (!day || day > dayOf()) return setFormError('Pick the day it happened (today or earlier).');
    const db = getSupabase();
    if (!db) return;
    setSaving(true);
    setFormError(null);
    try {
      await logWaste(db, venueId, { itemId: item.id, amount: buyUnits, unitCost: item.cost, reason, note, loggedAt: loggedAtFor(day) });
      track('waste_logged', { reason, backdated: day !== dayOf() });
      setSaved(`Logged: ${wasteAmountText(buyUnits, item)} of ${item.name}, ${wasteReasonLabel(reason).toLowerCase()}.`);
      setAmount('1');
      setNote('');
      setReload((n) => n + 1);
      onChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not log it. Try again.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(entry: WasteEntry) {
    const db = getSupabase();
    if (!db) return;
    setDeleting(entry.id);
    try {
      await deleteWaste(db, entry.id);
      setEntries((prev) => (prev ?? []).filter((x) => x.id !== entry.id));
      track('waste_removed', { reason: entry.reason });
      onChanged?.();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not remove it.');
    } finally {
      setDeleting(null);
    }
  }

  const segment = (active: boolean) => 'rounded px-3 py-1.5 text-sm ' + (active ? 'bg-brass text-ink' : 'text-cream hover:text-brass');
  const field = 'rounded-md border border-line bg-ink px-3 py-2 text-cream';

  return (
    <div className="flex flex-col gap-6" data-testid="waste-log">
      <div className="flex flex-col gap-1">
        <p className="font-serif text-2xl text-cream">Waste log</p>
        <p className="max-w-2xl text-xs text-muted">
          Bottles that leave the bar without being sold: one given to the kitchen, a spill, a broken bottle, wine that turned, a comp. Log it here and
          it comes out of the unaccounted gap on your next count, so the gap shows only what nobody can explain.
        </p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4 rounded-xl border border-brass/60 bg-panel p-4" data-testid="waste-form">
        {items.length === 0 && !loading ? (
          <p className="text-sm text-muted">Add bottles to your price list first, then log what goes to waste here.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Bottle
                <select value={itemId} onChange={(e) => setItemId(e.target.value)} className={field} data-testid="waste-item">
                  <option value="">Pick a bottle…</option>
                  {byCategory.map((g) => (
                    <optgroup key={g.c} label={INVENTORY_CATEGORY_LABEL[g.c]}>
                      {g.list.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                How many {unit ? unit.plural : 'bottles'}
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={field + ' tabular-nums'}
                  aria-describedby="waste-amount-hint"
                  data-testid="waste-amount"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Day
                <input type="date" value={day} max={dayOf()} onChange={(e) => setDay(e.target.value)} className={field} data-testid="waste-day" />
              </label>
            </div>
            <p id="waste-amount-hint" className="-mt-2 text-xs text-muted">
              {unit?.word === 'can' ? 'Loose cans or bottles from the case.' : 'Part of a bottle is fine: 0.5 is half.'}
              {preview !== null && (
                <>
                  {' '}
                  That&apos;s <span className="text-cream" data-testid="waste-preview">{formatMoney(preview)}</span> at cost.
                </>
              )}
            </p>

            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted">Why</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Why">
                {WASTE_REASONS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    role="radio"
                    aria-checked={reason === r.key}
                    onClick={() => setReason(r.key)}
                    className={'rounded-full border px-3 py-1 text-sm ' + (reason === r.key ? 'border-brass bg-brass text-ink' : 'border-line text-cream hover:border-brass')}
                    data-testid={`waste-reason-${r.key}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1 text-xs text-muted">
              Note (optional)
              <input
                value={note}
                maxLength={200}
                onChange={(e) => setNote(e.target.value)}
                placeholder={reason === 'kitchen' ? 'e.g. for the bourbon glaze' : 'e.g. dropped during close'}
                className={field}
                data-testid="waste-note"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={saving} className="rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60" data-testid="waste-submit">
                {saving ? 'Logging…' : 'Log waste'}
              </button>
              {saved && (
                <p className="text-sm text-good" role="status" data-testid="waste-saved">
                  {saved}
                </p>
              )}
              {formError && (
                <p className="text-sm text-warn" role="alert" data-testid="waste-error">
                  {formError}
                </p>
              )}
            </div>
          </>
        )}
      </form>

      {loadError && (
        <p className="text-sm text-warn" role="alert" data-testid="waste-load-error">
          {loadError}
        </p>
      )}

      {entries === null && !loadError ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : entries !== null && entries.length === 0 ? (
        <p className="text-sm text-muted" data-testid="waste-empty">
          Nothing logged yet.
        </p>
      ) : (
        <>
          <div className="flex rounded-md border border-line p-0.5 self-start" role="group" aria-label="View by">
            {HISTORY_GRAINS.map((g) => (
              <button
                key={g.key}
                type="button"
                className={segment(grain === g.key)}
                aria-pressed={grain === g.key}
                onClick={() => {
                  setGrain(g.key);
                  setShown(PAGE);
                }}
                data-testid={`waste-grain-${g.key}`}
              >
                {g.label}
              </button>
            ))}
          </div>
          <ul className="flex flex-col gap-3">
            {buckets.slice(0, shown).map((b) => (
              <li key={b.key} className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" data-testid="waste-period">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-serif text-xl text-cream" data-testid="waste-period-label">
                    {b.label}
                  </p>
                  <p className="tabular-nums text-cream" data-testid="waste-period-total">
                    {formatMoney(b.value)}
                  </p>
                </div>
                <p className="text-xs text-muted" data-testid="waste-period-reasons">
                  {wasteByReason(b.entries)
                    .map((r) => `${wasteReasonLabel(r.reason)} ${formatMoney(r.value)}`)
                    .join(' · ')}
                </p>
                <ul className="flex flex-col divide-y divide-line border-t border-line">
                  {b.entries.map((e) => {
                    const it = items.find((i) => i.id === e.itemId);
                    return (
                      <li key={e.id} className="flex items-start gap-3 py-2" data-testid="waste-entry">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm text-cream" data-testid="waste-entry-name">
                            {wasteAmountText(e.amount, it)} · {e.name}
                          </span>
                          <span className="block text-xs text-muted">
                            {new Date(e.loggedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} ·{' '}
                            <span data-testid="waste-entry-reason">{wasteReasonLabel(e.reason)}</span>
                            {e.note ? ` · ${e.note}` : ''}
                          </span>
                        </span>
                        <span className="flex flex-col items-end gap-1">
                          <span className="tabular-nums text-sm text-cream" data-testid="waste-entry-value">
                            {formatMoney(wasteValue(e))}
                          </span>
                          {(canEdit || e.userId === userId) && (
                            <button
                              type="button"
                              className="text-xs text-muted underline hover:text-warn disabled:opacity-60"
                              disabled={deleting === e.id}
                              onClick={() => void remove(e)}
                              data-testid="waste-entry-delete"
                            >
                              {deleting === e.id ? 'Removing…' : 'Remove'}
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          {buckets.length > shown && (
            <button type="button" className="self-start text-sm text-brass underline" onClick={() => setShown(shown + PAGE)} data-testid="waste-more">
              Show older
            </button>
          )}
        </>
      )}
    </div>
  );
}
