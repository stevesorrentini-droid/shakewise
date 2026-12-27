'use client';

import { useEffect, useId, useState } from 'react';
import { track } from '@/lib/analytics';
import { COCKTAILS_CHANGED_EVENT, listAccountCocktails, loadLocalCocktails, type SavedCocktail } from '@/lib/cocktails';
import { search, type SearchHit } from '@/lib/search';
import { getSupabase } from '@/lib/supabase';
import { openBatch, openCocktail, openItem, openPlace, openTool } from '@/lib/tool-events';
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';
import { usePriceList } from './usePriceList';
import { useVenue } from './VenueProvider';

const KIND_LABEL: Record<SearchHit['kind'], string> = { bottle: 'Bottle', cocktail: 'Cocktail', batch: 'Batch', place: 'Go to', tool: 'Open' };

/**
 * Search everything, at the top: any bottle, cocktail, house-made syrup or batch, or a tool by what
 * it's for. Pick one (tap, or Enter for the first) and it opens where it lives. Cocktails are read
 * when you start searching, and again when they change.
 */
export default function SearchBox() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const { items } = usePriceList();
  const venueId = session ? (venue?.id ?? null) : null;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [cocktails, setCocktails] = useState<SavedCocktail[]>([]);
  const [wanted, setWanted] = useState(0);
  const listId = useId();

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    const db = getSupabase();
    const load = db && venueId ? listAccountCocktails(db, venueId) : Promise.resolve(loadLocalCocktails());
    load.then((c) => !cancelled && setCocktails(c)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [wanted, venueId]);
  useEffect(() => {
    const changed = () => setWanted((n) => (n ? n + 1 : n));
    window.addEventListener(COCKTAILS_CHANGED_EVENT, changed);
    return () => window.removeEventListener(COCKTAILS_CHANGED_EVENT, changed);
  }, []);

  const hits = search(query, { items, cocktails });

  function go(hit: SearchHit) {
    track('search_opened', { kind: hit.kind, chars: query.trim().length });
    if (hit.kind === 'bottle') openItem(hit.id);
    else if (hit.kind === 'cocktail') openCocktail(hit.id);
    else if (hit.kind === 'batch') openBatch(hit.planId);
    else if (hit.kind === 'place') openPlace(hit.place);
    else openTool(hit.tool);
    setQuery('');
    setActive(0);
  }

  return (
    <div className="relative" data-testid="search">
      <input
        type="search"
        className={inputClass + ' w-full'}
        placeholder="Search bottles, cocktails and tools"
        value={query}
        onFocus={() => setWanted((n) => n || 1)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && hits[active]) {
            e.preventDefault();
            go(hits[active]);
          } else if (e.key === 'Escape') setQuery('');
        }}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Search bottles, cocktails and tools"
        enterKeyHint="go"
        data-testid="search-input"
      />
      {query.trim() !== '' && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-96 overflow-y-auto rounded-lg border border-line bg-raised shadow-xl" data-testid="search-results">
          {hits.length === 0 ? (
            <li className="px-4 py-3 text-sm text-muted" data-testid="search-empty">
              Nothing called &ldquo;{query.trim()}&rdquo;. Try part of a name.
            </li>
          ) : (
            hits.map((h, i) => (
              <li key={`${h.kind}-${h.label}-${i}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(h)}
                  className={'flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left ' + (i === active ? 'bg-brass/15' : '')}
                  data-testid="search-hit"
                  data-kind={h.kind}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-cream">{h.label}</span>
                    <span className="block truncate text-xs text-muted">{h.detail}</span>
                  </span>
                  <span className="shrink-0 text-[10px] uppercase tracking-wider text-brass">{KIND_LABEL[h.kind]}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
