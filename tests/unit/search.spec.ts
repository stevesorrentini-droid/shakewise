import { expect, test } from '@playwright/test';
import type { SavedCocktail } from '../../src/lib/cocktails';
import type { PriceItem } from '../../src/lib/price-list';
import { search } from '../../src/lib/search';

// Search everything: bottles, cocktails, house-made recipes, batches and tools, best match first.

const bottle = (id: string, name: string, category = 'spirit') => ({ id, name, category, cost: 27 }) as unknown as PriceItem;
const cocktail = (id: string, name: string, extra: Partial<SavedCocktail> = {}) => ({ id, name, rows: [], sellPrice: '15', targetPct: '20', ...extra }) as SavedCocktail;
const data = {
  items: [bottle('bt', 'Buffalo Trace'), bottle('mod', 'Modelo Especial', 'beer')],
  cocktails: [
    cocktail('of', 'Old Fashioned', { batchPlans: [{ id: 'p1', target: 'drinks', containerMl: 0, drinks: 40 } as never] }),
    cocktail('hs', 'Honey syrup', { sellPrice: '', batch: { yieldMl: 1000 } as never }),
  ],
};

test.describe('Search', () => {
  test('bottles, cocktails and their batches, best match first', () => {
    expect(search('old', data).map((h) => [h.kind, h.label, h.detail])).toEqual([
      ['cocktail', 'Old Fashioned', 'Cocktail · $15.00'],
      ['batch', 'Old Fashioned batch', 'Batch · 40 drinks'],
    ]);
    expect(search('buff', data)[0]).toMatchObject({ kind: 'bottle', id: 'bt', detail: 'Spirits · $27.00' });
    expect(search('honey', data)[0]).toMatchObject({ kind: 'cocktail', detail: 'House-made' });
  });

  test('tools by what they are for; nothing for nonsense', () => {
    expect(search('invoice', data)[0]).toMatchObject({ kind: 'tool', tool: 'scan' });
    expect(search('keg', data)[0]).toMatchObject({ kind: 'place', place: 'beer' });
    expect(search('order list', data)[0]).toMatchObject({ kind: 'place', place: 'inventory' });
    expect(search('zzz', data)).toEqual([]);
    expect(search(' ', data)).toEqual([]);
  });
});
