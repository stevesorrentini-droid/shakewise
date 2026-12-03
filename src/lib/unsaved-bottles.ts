import { normalizePriceItem, type PriceItem, type PriceItemInput } from './price-list';

/**
 * Bottles added before signing in. They last while this tab is open (a refresh keeps them),
 * and move into the account when you sign in. Signing in is what saves them.
 */
const KEY = 'shakewise.unsavedBottles.v1';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null; // private mode or storage blocked: the list still works until the tab closes
  }
}

const isItem = (v: unknown): v is PriceItem => {
  const o = v as Record<string, unknown>;
  return Boolean(o) && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.cost === 'number' && typeof o.size_ml === 'number';
};

export function loadUnsavedBottles(): PriceItem[] {
  try {
    const parsed: unknown = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isItem) : [];
  } catch {
    return [];
  }
}

export function storeUnsavedBottles(items: PriceItem[]): void {
  try {
    const s = storage();
    if (!s) return;
    if (items.length === 0) s.removeItem(KEY);
    else s.setItem(KEY, JSON.stringify(items));
  } catch {
    // Full or blocked storage: keep going with what's in memory.
  }
}

/** A saved-shaped bottle from what was typed: new ones get an id now, so cocktails can link to them. */
export function toUnsavedBottle(input: PriceItemInput): PriceItem {
  return { ...normalizePriceItem(input), id: input.id ?? crypto.randomUUID() };
}

/** What happened to the bottles added before signing in. One already on the list keeps its saved price. */
export function movedNotice(moved: number, alreadyThere: number): string {
  const n = (k: number) => `${k} bottle${k === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (moved > 0) parts.push(`Saved ${n(moved)} from before you signed in to your account.`);
  if (alreadyThere > 0) {
    parts.push(
      `${n(alreadyThere)} ${alreadyThere === 1 ? 'was' : 'were'} already on your list, so ${alreadyThere === 1 ? 'its' : 'their'} saved price stayed.`,
    );
  }
  return parts.join(' ');
}
