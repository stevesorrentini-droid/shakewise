/**
 * Search everything: one box for any bottle, cocktail, house-made syrup or batch, and the tools by
 * what they're for ("scan invoice", "inventory", "pour cost"). Plain data so it's unit-tested.
 * (Searwise has the kitchen's version.)
 */
import { CATEGORY_LABELS } from './bottle-types';
import type { SavedCocktail } from './cocktails';
import { formatMoney } from './costing';
import type { PriceItem } from './price-list';
import type { TodayPlace } from './today';
import type { Tool } from './tool-events';

export type SearchHit =
  | { kind: 'bottle'; id: string; label: string; detail: string }
  | { kind: 'cocktail'; id: string; label: string; detail: string }
  | { kind: 'batch'; planId: string; label: string; detail: string }
  | { kind: 'place'; place: TodayPlace; label: string; detail: string }
  | { kind: 'tool'; tool: Tool; label: string; detail: string };

type Go = { place: TodayPlace } | { tool: Tool };
/** The tabs and tools, with the words a bartender or manager might type for each. */
export const TOOLS: (Go & { label: string; detail: string; words: string[] })[] = [
  { place: 'spirits', label: 'Spirits', detail: 'Pour cost for liquor', words: ['spirits', 'liquor', 'pour cost', 'shot', 'whiskey', 'vodka', 'tequila', 'rum', 'gin'] },
  { place: 'wine', label: 'Wine', detail: 'Cost by the glass', words: ['wine', 'glass', 'by the glass', 'bottle'] },
  { place: 'sake', label: 'Sake', detail: 'Cost a pour of sake', words: ['sake'] },
  { place: 'beer', label: 'Beer', detail: 'Draft kegs and packaged', words: ['beer', 'draft', 'keg', 'can', 'case', 'pint'] },
  { place: 'cocktails', label: 'Cocktails', detail: 'Cost a cocktail, spec sheets, house-made syrups', words: ['cocktail', 'cocktails', 'spec', 'spec sheet', 'syrup', 'house-made', 'recipe', 'mocktail'] },
  { place: 'batches', label: 'Batches', detail: 'Batch a cocktail, prep labels', words: ['batch', 'batches', 'dilution', 'prep labels', 'labels', 'day dots'] },
  { place: 'menu', label: 'Menu check-up', detail: 'Every drink against its target pour cost', words: ['menu', 'check-up', 'pour cost', 'over target', 'price'] },
  { place: 'inventory', label: 'Inventory', detail: 'Count, order list, sales, waste', words: ['inventory', 'count', 'order', 'order list', 'par', 'waste', 'sales', 'variance', 'voice'] },
  { tool: 'scan', label: 'Scan an invoice', detail: 'Read a distributor invoice into your prices', words: ['scan', 'invoice', 'distributor', 'delivery'] },
  { tool: 'import', label: 'Import bottle list', detail: 'From Excel, Google Sheets or a PDF', words: ['import', 'bottle list', 'excel', 'spreadsheet', 'upload'] },
  { tool: 'add', label: 'Add a bottle', detail: 'Put a bottle on your price list', words: ['add', 'add bottle', 'new bottle'] },
];

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

/** 0 the whole name, 1 the start of the name, 2 the start of a word, 3 anywhere; null for no match. */
function rank(text: string, q: string): number | null {
  const t = norm(text);
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s(),/'’-]+/).some((w) => w.startsWith(q))) return 2;
  return t.includes(q) ? 3 : null;
}

export function search(query: string, data: { items: PriceItem[]; cocktails: SavedCocktail[] }, max = 8): SearchHit[] {
  const q = norm(query);
  if (!q) return [];
  const scored: { hit: SearchHit; score: number }[] = [];
  for (const t of TOOLS) {
    const best = Math.min(...[t.label, ...t.words].map((w) => rank(w, q) ?? 9));
    if (best >= 9) continue;
    const hit: SearchHit = 'place' in t ? { kind: 'place', place: t.place, label: t.label, detail: t.detail } : { kind: 'tool', tool: t.tool, label: t.label, detail: t.detail };
    scored.push({ hit, score: best + 0.5 });
  }
  for (const i of data.items) {
    const r = rank(i.name, q);
    if (r === null) continue;
    scored.push({ hit: { kind: 'bottle', id: i.id, label: i.name, detail: `${CATEGORY_LABELS[i.category]} · ${formatMoney(i.cost)}` }, score: r + 0.2 });
  }
  for (const c of data.cocktails) {
    const name = c.name.trim();
    if (!name) continue;
    const r = rank(name, q);
    if (r !== null) scored.push({ hit: { kind: 'cocktail', id: c.id, label: name, detail: c.batch ? 'House-made' : c.sellPrice ? `Cocktail · ${formatMoney(Number(c.sellPrice))}` : 'Cocktail' }, score: r });
    for (const p of c.batchPlans ?? []) {
      const label = `${name} batch`;
      const rb = rank(label, q);
      if (rb !== null) scored.push({ hit: { kind: 'batch', planId: p.id, label, detail: p.target === 'drinks' ? `Batch · ${p.drinks} drinks` : `Batch · ${Math.round(p.containerMl)} ml` }, score: rb + 0.3 });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.hit.label.localeCompare(b.hit.label))
    .slice(0, max)
    .map((s) => s.hit);
}
