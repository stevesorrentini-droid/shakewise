import type { SupabaseClient } from '@supabase/supabase-js';
import { listAccountCocktails, type SavedCocktail } from '../cocktails';
import { batchVoiceItem, countableBatches } from '../batch-count';
import { toItem } from '../price-list';
import type { VoiceItem } from '../voice-count';

/**
 * What a spoken or uploaded count can be matched to: the venue's bottles, then its batches
 * (house-made recipes and batches from the Batches tab). From the database, never the request.
 * Null when the price list couldn't be read.
 */
export async function countTargets(db: SupabaseClient, venueId: string): Promise<{ bottles: number; targets: VoiceItem[] } | null> {
  const { data: rows, error } = await db.from('price_items').select('*').eq('venue_id', venueId);
  if (error) return null;
  const items = (rows ?? []).map((r) => toItem(r as Record<string, unknown>));
  const bottles: VoiceItem[] = items.map((i) => ({
    id: i.id,
    name: i.name,
    type: i.type ?? '',
    format: i.format ?? 'bottle',
    sizeMl: i.size_ml,
    unitsPerCase: i.units_per_case ?? null,
  }));
  let cocktails: SavedCocktail[] = [];
  try {
    cocktails = await listAccountCocktails(db, venueId);
  } catch {
    // Without them the count matches bottles only, as before.
  }
  const batches = items.length > 0 ? countableBatches(cocktails, items).map(batchVoiceItem) : [];
  return { bottles: bottles.length, targets: [...bottles, ...batches] };
}
