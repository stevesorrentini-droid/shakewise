import type { SupabaseClient } from '@supabase/supabase-js';
import type { CountDraft } from '@/components/CountSheet';
import type { SaleLine } from './inventory';

/**
 * A count in progress, kept in the account as it's typed (count_drafts, 021_count_drafts.sql):
 * one per person per venue, so it survives a closed tab or a switch to another phone. It's never
 * a real count until Save count, so it never shows in the counts list, cost % or reports.
 */

/** A draft as stored: only what a count in progress holds, so an odd row never breaks the sheet. */
export function cleanDraft(raw: unknown): CountDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (typeof d.date !== 'string' || !d.entries || typeof d.entries !== 'object' || Array.isArray(d.entries)) return null;
  const entries: CountDraft['entries'] = {};
  for (const [id, e] of Object.entries(d.entries as Record<string, unknown>)) {
    if (!e || typeof e !== 'object') continue;
    const x = e as Record<string, unknown>;
    entries[id] = {
      full: typeof x.full === 'string' ? x.full : '',
      partial: typeof x.partial === 'number' && Number.isFinite(x.partial) ? x.partial : 0,
      received: typeof x.received === 'string' ? x.received : '',
      ...(typeof x.invoiced === 'number' ? { invoiced: x.invoiced } : {}),
    };
  }
  return {
    date: d.date,
    note: typeof d.note === 'string' ? d.note : '',
    entries,
    ...(typeof d.editingId === 'string' ? { editingId: d.editingId } : {}),
    ...(typeof d.invoicedSince === 'string' ? { invoicedSince: d.invoicedSince } : {}),
    ...(typeof d.changedAt === 'number' ? { changedAt: d.changedAt } : {}),
    ...(Array.isArray(d.sales) ? { sales: cleanSales(d.sales) } : {}),
    ...(d.batches && typeof d.batches === 'object' && !Array.isArray(d.batches) ? { batches: cleanBatchEntries(d.batches as Record<string, unknown>) } : {}),
  };
}

function cleanBatchEntries(raw: Record<string, unknown>): NonNullable<CountDraft['batches']> {
  const out: NonNullable<CountDraft['batches']> = {};
  for (const [key, e] of Object.entries(raw).slice(0, 500)) {
    if (!e || typeof e !== 'object') continue;
    const x = e as Record<string, unknown>;
    out[key] = {
      full: typeof x.full === 'string' ? x.full.replace(/[^\d]/g, '').slice(0, 5) : '',
      partial: typeof x.partial === 'number' && Number.isFinite(x.partial) ? Math.min(Math.max(0, x.partial), 0.9) : 0,
    };
  }
  return out;
}

function cleanSales(raw: unknown[]): SaleLine[] {
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && typeof (s as Record<string, unknown>).key === 'string')
    .map((s) => ({ key: String(s.key), name: typeof s.name === 'string' ? s.name : '', sold: Math.max(0, Math.floor(Number(s.sold) || 0)) }))
    .filter((s) => s.sold > 0);
}

/** The newer of two drafts of the same count (this device's and the account's). */
export function newerDraft(local: CountDraft | null, saved: CountDraft | null): CountDraft | null {
  if (!saved) return local;
  if (!local) return saved;
  return (saved.changedAt ?? 0) > (local.changedAt ?? 0) ? saved : local;
}

export async function loadAccountDraft(db: SupabaseClient, userId: string, venueId: string): Promise<CountDraft | null> {
  const { data, error } = await db.from('count_drafts').select('draft').eq('user_id', userId).eq('venue_id', venueId).maybeSingle();
  if (error) throw new Error(error.message);
  return cleanDraft((data as { draft?: unknown } | null)?.draft);
}

export async function saveAccountDraft(db: SupabaseClient, userId: string, venueId: string, draft: CountDraft): Promise<void> {
  const { error } = await db
    .from('count_drafts')
    .upsert({ user_id: userId, venue_id: venueId, draft, updated_at: new Date().toISOString() }, { onConflict: 'user_id,venue_id' });
  if (error) throw new Error(error.message);
}

export async function deleteAccountDraft(db: SupabaseClient, userId: string, venueId: string): Promise<void> {
  const { error } = await db.from('count_drafts').delete().eq('user_id', userId).eq('venue_id', venueId);
  if (error) throw new Error(error.message);
}
