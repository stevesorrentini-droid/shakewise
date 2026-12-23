/**
 * Count by voice: the bartender says the count out loud ("Tito's, three and a half. Campari two.
 * Modelo keg, point six"), the phone turns it into text, and the AI matches each bottle to the price list.
 * Nothing changes on the count until the bartender reviews the list and taps Fill in.
 *
 * Pure functions only, so they're easy to unit-test.
 */

/** A bottle on the price list, as the voice reader needs it. */
export interface VoiceItem {
  id: string;
  name: string;
  type: string;
  format: 'bottle' | 'keg' | 'case';
  sizeMl: number;
  unitsPerCase: number | null;
  /** A house-made recipe or a batched cocktail, counted in whole batches plus tenths. */
  batch?: boolean;
}

/** One thing heard: a bottle and how many. Several lines can be the same bottle (well + back stock). */
export interface VoiceLine {
  id: string;
  /** The words as heard, so a wrong match is easy to spot. */
  heard: string;
  /** The price-list bottle, or null when it isn't on the list (or the reader wasn't sure). */
  itemId: string | null;
  /** Full bottles, kegs or cases. */
  full: number;
  /** The open one: tenths for a bottle or keg (0 to 0.9), loose cans or bottles for a case. */
  partial: number;
  note: string;
}

/** What goes onto the count for one bottle: every line for it, added up. */
export interface VoiceTotal {
  itemId: string;
  full: number;
  partial: number;
  /** How many times it was said (more than once = counted in two places and added up). */
  times: number;
}

export const MAX_TRANSCRIPT = 20_000;
export const DAILY_VOICE_LIMIT = 40;
export const VOICE_LOG_PREFIX = 'voice:';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** Cases are counted as full cases plus loose cans; bottles and kegs as full plus tenths. */
export function countsLoose(item: Pick<VoiceItem, 'format' | 'unitsPerCase'>): boolean {
  return item.format === 'case' && (item.unitsPerCase ?? 0) > 0;
}

/**
 * Puts a full + open amount into the count's terms. An open bottle is rounded to the nearest tenth
 * ("a quarter" → 0.3); a whole bottle in the open part moves to full (1.4 open = 1 full + 0.4);
 * loose cans of a full case or more move to full cases.
 */
export function normalize(item: Pick<VoiceItem, 'format' | 'unitsPerCase'>, full: number, partial: number): { full: number; partial: number } {
  let f = Number.isFinite(full) ? Math.max(0, full) : 0;
  let p = Number.isFinite(partial) ? Math.max(0, partial) : 0;
  // "Two and a half" can come back as full 2.5: the fraction is the open one.
  const fraction = f - Math.floor(f);
  f = Math.floor(f);
  if (countsLoose(item)) {
    const per = item.unitsPerCase as number;
    p = Math.round(p + fraction * per);
    f += Math.floor(p / per);
    p = p % per;
  } else {
    let tenths = Math.round((p + fraction) * 10);
    f += Math.floor(tenths / 10);
    tenths = tenths % 10;
    p = tenths / 10;
  }
  return { full: Math.min(f, 9999), partial: p };
}

/**
 * The AI's reply, checked: every bottle must be on the list (anything else becomes "not on your list"),
 * amounts are whole bottles plus a tenth (or loose cans), and lines with nothing heard are dropped.
 */
export function cleanVoiceRead(raw: unknown, items: VoiceItem[]): VoiceLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const r = raw && typeof raw === 'object' ? (raw as { lines?: unknown }) : {};
  const lines = Array.isArray(r.lines) ? r.lines : [];
  const out: VoiceLine[] = [];
  lines.slice(0, 1000).forEach((l, i) => {
    const line = l && typeof l === 'object' ? (l as Record<string, unknown>) : {};
    const heard = text(line.heard, 160);
    if (!heard) return;
    const item = typeof line.match === 'string' ? byId.get(line.match) : undefined;
    const full = typeof line.full === 'number' ? line.full : Number(line.full);
    const open = typeof line.open === 'number' ? line.open : Number(line.open);
    const amounts = item ? normalize(item, full, open) : normalize({ format: 'bottle', unitsPerCase: null }, full, open);
    out.push({ id: `v${i}`, heard, itemId: item?.id ?? null, ...amounts, note: text(line.note, 160) });
  });
  return out;
}

/** Every matched line added up per bottle, in the order first heard. */
export function voiceTotals(lines: VoiceLine[], items: VoiceItem[]): VoiceTotal[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const totals = new Map<string, VoiceTotal>();
  for (const l of lines) {
    const item = l.itemId ? byId.get(l.itemId) : undefined;
    if (!item) continue;
    const t = totals.get(item.id) ?? { itemId: item.id, full: 0, partial: 0, times: 0 };
    const sum = normalize(item, t.full + l.full, t.partial + l.partial);
    totals.set(item.id, { itemId: item.id, ...sum, times: t.times + 1 });
  }
  return [...totals.values()];
}

/** "3 full + 0.5", "2 cases + 6 loose", "none": how an amount is shown in the review. */
export function amountLabel(item: Pick<VoiceItem, 'format' | 'unitsPerCase' | 'batch'>, full: number, partial: number): string {
  if (full === 0 && partial === 0) return 'none';
  const unit = item.batch ? 'batch' : item.format === 'keg' ? 'keg' : item.format === 'case' ? 'case' : 'bottle';
  const fullText = `${full} ${unit}${full === 1 ? '' : unit === 'batch' ? 'es' : 's'}`;
  if (partial === 0) return fullText;
  const openText = countsLoose(item) ? `${partial} loose` : `${partial.toFixed(1).replace(/^0/, '')} open`;
  return full === 0 ? openText : `${fullText} + ${openText}`;
}

/** "id | Tito's Handmade Vodka | Vodka | 1 L bottle | bottles + tenths", one per line, for the AI. */
export function itemsForPrompt(items: VoiceItem[]): string {
  return items
    .map((i) => {
      if (i.batch) {
        const made = i.sizeMl >= 1000 ? `${Math.round(i.sizeMl / 10) / 100} L` : `${Math.round(i.sizeMl)} ml`;
        return [i.id, i.name, 'house batch', `one batch is ${made}`, 'full batches + tenths of the open one'].join(' | ');
      }
      const size =
        i.format === 'keg'
          ? 'keg'
          : i.format === 'case'
            ? `case of ${i.unitsPerCase ?? '?'} × ${Math.round(i.sizeMl)} ml`
            : i.sizeMl >= 1000
              ? `${Math.round(i.sizeMl / 100) / 10} L bottle`
              : `${Math.round(i.sizeMl)} ml bottle`;
      const how = countsLoose(i) ? 'cases + loose units' : 'full + tenths of the open one';
      return [i.id, i.name, i.type, size, how].filter(Boolean).join(' | ');
    })
    .join('\n');
}
