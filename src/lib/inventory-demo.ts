/**
 * The Inventory demo: what a signed-out visitor counts before being asked for an email. A small
 * example back bar, and a spoken count read right here in the browser (no AI, no account), so trying
 * it costs nothing. Signed in, the AI reads the count against the bar's own list instead.
 */

import type { DraftEntry } from '@/components/CountSheet';
import type { PriceItem } from './price-list';
import type { VoiceItem, VoiceLine } from './voice-count';
import { normalize } from './voice-count';

/** Example bottles at example prices, one of each kind of thing a bar counts. */
export const DEMO_ITEMS: PriceItem[] = [
  { id: 'demo-titos', name: "Tito's Handmade Vodka", category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 1000, cost: 24, units_per_case: null, par: 6 },
  { id: 'demo-grey-goose', name: 'Grey Goose', category: 'spirit', type: 'Vodka', format: 'bottle', size_ml: 750, cost: 30, units_per_case: null, par: 2 },
  { id: 'demo-buffalo-trace', name: 'Buffalo Trace', category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 28, units_per_case: null, par: 3 },
  { id: 'demo-makers', name: "Maker's Mark", category: 'spirit', type: 'Bourbon', format: 'bottle', size_ml: 750, cost: 30, units_per_case: null, par: 2 },
  { id: 'demo-espolon', name: 'Espolòn Blanco', category: 'spirit', type: 'Tequila', format: 'bottle', size_ml: 750, cost: 24, units_per_case: null, par: 4 },
  { id: 'demo-hendricks', name: "Hendrick's Gin", category: 'spirit', type: 'Gin', format: 'bottle', size_ml: 750, cost: 34, units_per_case: null, par: 2 },
  { id: 'demo-campari', name: 'Campari', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 31, units_per_case: null, par: 2 },
  { id: 'demo-aperol', name: 'Aperol', category: 'spirit', type: 'Liqueur', format: 'bottle', size_ml: 1000, cost: 26, units_per_case: null, par: 2 },
  { id: 'demo-cabernet', name: 'House Cabernet', category: 'wine', type: 'Red', format: 'bottle', size_ml: 750, cost: 12, units_per_case: null, par: 12 },
  { id: 'demo-modelo', name: 'Modelo Especial', category: 'beer', type: 'Lager', format: 'keg', size_ml: 58673.84, cost: 180, units_per_case: null, par: 1 },
  { id: 'demo-miller', name: 'Miller Lite', category: 'beer', type: 'Lager', format: 'case', size_ml: 355, cost: 28, units_per_case: 24, par: 2 },
];

/** What people say for each demo bottle, longest first so "grey goose" wins over "goose". */
const ALIASES: Record<string, string[]> = {
  'demo-titos': ["tito's", 'titos', 'tito', 'teetos'],
  'demo-grey-goose': ['grey goose', 'gray goose', 'goose'],
  'demo-buffalo-trace': ['buffalo trace', 'buffalo', 'bt'],
  'demo-makers': ["maker's mark", 'makers mark', "maker's", 'makers', 'maker'],
  'demo-espolon': ['espolon blanco', 'espolon', 'espolòn'],
  'demo-hendricks': ["hendrick's", 'hendricks', 'hendrick'],
  'demo-campari': ['campari', 'camp ari', 'compari'],
  'demo-aperol': ['aperol', 'apparel'],
  'demo-cabernet': ['house cabernet', 'house cab', 'cabernet', 'cab'],
  'demo-modelo': ['modelo especial', 'modelo keg', 'modelo'],
  'demo-miller': ['miller lite', 'miller light', 'miller'],
};

export const demoVoiceItems: VoiceItem[] = DEMO_ITEMS.map((i) => ({
  id: i.id,
  name: i.name,
  type: i.type,
  format: i.format as VoiceItem['format'],
  sizeMl: i.size_ml,
  unitsPerCase: i.units_per_case,
}));

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, none: 0, empty: 0, out: 0, nothing: 0, no: 0,
  one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

/** Words that belong to a count but aren't amounts: skipped. */
const FILLER = new Set(['and', 'a', 'an', 'full', 'bottles', 'bottle', 'kegs', 'keg', 'cases', 'case', 'loose', 'cans', 'open', 'of', 'the', 'in', 'well', 'back', 'bar', 'at']);

function numberOf(word: string): number | null {
  if (/^\d+(\.\d+)?$/.test(word)) return Number(word);
  if (/^\.\d+$/.test(word)) return Number(`0${word}`);
  return word in NUMBER_WORDS ? NUMBER_WORDS[word] : null;
}

/**
 * The amount in words after a bottle's name: "three and a half", "1.7", "one point four",
 * "seven tenths", "two cases and six", "empty". Full bottles first, then the open one.
 */
export function parseSpokenAmount(words: string[], item: Pick<VoiceItem, 'format' | 'unitsPerCase'>): { full: number; partial: number } {
  const plain: number[] = [];
  let partial: number | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'point' && i + 1 < words.length) {
      const n = numberOf(words[i + 1]);
      if (n !== null && n < 10) {
        partial = n / 10;
        i++;
        continue;
      }
    }
    if (w === 'half') {
      partial = 0.5;
      continue;
    }
    if (w === 'quarter') {
      partial = 0.25;
      continue;
    }
    if (w === 'quarters' && plain.length > 0 && plain[plain.length - 1] === 3) {
      plain.pop();
      partial = 0.75;
      continue;
    }
    if ((w === 'tenths' || w === 'tenth') && plain.length > 0) {
      partial = (plain.pop() as number) / 10;
      continue;
    }
    if (FILLER.has(w)) continue;
    const n = numberOf(w);
    if (n !== null) plain.push(n);
  }
  const full = plain[0] ?? 0;
  // A case: "two cases and six" = 2 cases + 6 loose.
  if (partial === null && plain.length > 1 && item.format === 'case') partial = plain[1];
  return normalize(item, full, partial ?? 0);
}

/**
 * A spoken count, read against the demo bottles: each name heard starts a line, and the words up to
 * the next name are its amount. Good for the demo's handful of bottles; the real count uses the AI.
 */
export function readDemoCount(transcript: string): VoiceLine[] {
  const words = transcript
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/(\d)\.(\d)/g, '$1DOT$2')
    .replace(/[^a-z0-9'òDOT ]+/gi, ' ')
    .replace(/DOT/g, '.')
    .split(/\s+/)
    .filter(Boolean);
  const aliases = Object.entries(ALIASES)
    .flatMap(([id, names]) => names.map((n) => ({ id, parts: n.split(' ') })))
    .sort((a, b) => b.parts.length - a.parts.length);
  const mentions: { id: string; start: number; end: number }[] = [];
  for (let i = 0; i < words.length; i++) {
    const hit = aliases.find((a) => a.parts.every((p, k) => words[i + k] === p));
    if (hit) {
      mentions.push({ id: hit.id, start: i, end: i + hit.parts.length });
      i += hit.parts.length - 1;
    }
  }
  const byId = new Map(demoVoiceItems.map((i) => [i.id, i]));
  return mentions.map((m, n) => {
    const until = mentions[n + 1]?.start ?? words.length;
    const item = byId.get(m.id) as VoiceItem;
    return {
      id: `d${n}`,
      heard: words.slice(m.start, until).join(' '),
      itemId: m.id,
      ...parseSpokenAmount(words.slice(m.end, until), item),
      note: '',
    };
  });
}

/**
 * The demo count, kept in this browser while the visitor signs in, so an empty new account can offer
 * "Keep the demo bar" with what they counted. Old ones (2 days) are ignored.
 */
const DEMO_COUNT_KEY = 'shakewise:demo-count';
const DEMO_COUNT_DAYS = 2;

export interface DemoCount {
  entries: Record<string, DraftEntry>;
  note: string;
  savedAt: number;
}

export function rememberDemoCount(draft: { entries: DemoCount['entries']; note: string }, now = Date.now()): void {
  try {
    const counted = Object.values(draft.entries).some((e) => e.full !== '' || e.partial > 0);
    if (!counted) window.localStorage.removeItem(DEMO_COUNT_KEY);
    else window.localStorage.setItem(DEMO_COUNT_KEY, JSON.stringify({ entries: draft.entries, note: draft.note, savedAt: now }));
  } catch {
    // Storage blocked: nothing to carry over, which is fine.
  }
}

export function recallDemoCount(now = Date.now()): DemoCount | null {
  try {
    const raw = window.localStorage.getItem(DEMO_COUNT_KEY);
    const parsed = raw ? (JSON.parse(raw) as DemoCount) : null;
    if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.entries) return null;
    if (now - parsed.savedAt > DEMO_COUNT_DAYS * 24 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function forgetDemoCount(): void {
  try {
    window.localStorage.removeItem(DEMO_COUNT_KEY);
  } catch {
    // Nothing to do.
  }
}

/** How many demo bottles a remembered count has numbers for. */
export function demoCounted(count: DemoCount | null): number {
  return count ? Object.values(count.entries).filter((e) => e.full !== '' || e.partial > 0).length : 0;
}

/** The remembered count, moved onto the account's copies of the demo bottles (demo id → new id). */
export function moveDemoEntries(count: DemoCount, newIds: Record<string, string>): DemoCount['entries'] {
  return Object.fromEntries(
    Object.entries(count.entries)
      .filter(([id]) => newIds[id])
      .map(([id, entry]) => [newIds[id], entry]),
  );
}
