'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { loadAccountDraft } from '@/lib/count-drafts';
import { listCounts } from '@/lib/inventory-db';
import type { InventoryCount } from '@/lib/inventory';
import { getSupabase } from '@/lib/supabase';
import { todayItems, type TodayTone } from '@/lib/today';
import { openPlace } from '@/lib/tool-events';
import { listUploads, type UploadRecord } from '@/lib/upload-history';
import { useAuth } from './AuthProvider';
import type { CountDraft } from './CountSheet';
import { usePlan } from './usePlan';
import { usePriceList } from './usePriceList';
import { useVenue } from './VenueProvider';

const HIDE_KEY = 'shakewise:today-hidden';
const TONE_DOT: Record<TodayTone, string> = { urgent: 'bg-bad', todo: 'bg-brass', info: 'bg-muted' };

type Loaded = { venueId: string; count: InventoryCount | null; draft: CountDraft | null; uploads: UploadRecord[] };

/**
 * Today, at the top: what needs the bar this shift, from what's already in Shakewise, each line one
 * tap from where it's done. Signed in with a venue; refreshes when you come back to the tab.
 */
export default function TodayCard() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const plan = usePlan();
  const { items } = usePriceList();
  const venueId = session ? (venue?.id ?? null) : null;
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [now, setNow] = useState(0);
  const [reload, setReload] = useState(0);
  const [hidden, setHidden] = useState<boolean | null>(null);

  useEffect(() => {
    const db = getSupabase();
    if (!db || !venueId || !userId) return;
    let cancelled = false;
    // Each piece on its own: a failure (or no Pro) leaves that piece out rather than the card.
    Promise.all([
      listCounts(db, venueId, 1)
        .then((c) => c[0] ?? null)
        .catch(() => null),
      loadAccountDraft(db, userId, venueId).catch(() => null),
      listUploads(db, venueId).catch(() => [] as UploadRecord[]),
    ]).then(([count, draft, uploads]) => {
      if (cancelled) return;
      setLoaded({ venueId, count, draft, uploads });
      setNow(Date.now());
      try {
        setHidden(window.localStorage.getItem(HIDE_KEY) === '1');
      } catch {
        setHidden(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [venueId, userId, reload]);

  // Back on the tab: fresh data.
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && setReload((n) => n + 1);
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  if (!venueId || !loaded || loaded.venueId !== venueId || hidden === null || plan === 'loading') return null;

  const list = todayItems({
    now: new Date(now),
    items,
    counting: plan === 'pro' || plan === 'beta',
    lastCount: loaded.count,
    draft: loaded.draft,
    uploads: loaded.uploads,
  });
  const urgent = list.filter((i) => i.tone === 'urgent').length;
  const day = new Date(now).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

  function toggle() {
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(HIDE_KEY, next ? '1' : '0');
    } catch {
      // Fine without it.
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4" aria-label="Today" data-testid="today">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-serif text-2xl text-cream">Today</span>
          <span className="text-sm text-muted">{day}</span>
          <span className="text-sm text-muted" data-testid="today-summary">
            {list.length === 0 ? '· all set' : `· ${list.length} to look at${urgent ? `, ${urgent} now` : ''}`}
          </span>
        </h2>
        <button type="button" onClick={toggle} className="min-h-10 shrink-0 px-2 text-sm text-muted underline hover:text-cream" aria-expanded={!hidden} data-testid="today-toggle">
          {hidden ? 'Show' : 'Hide'}
        </button>
      </div>
      {!hidden &&
        (list.length === 0 ? (
          <p className="text-sm text-cream" data-testid="today-clear">
            Nothing waiting: no count left half done, nothing below par, no price jumps.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {list.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => {
                    track('today_opened', { item: i.id, place: i.place });
                    openPlace(i.place);
                  }}
                  className="flex w-full items-start gap-3 py-2.5 text-left hover:bg-raised/50"
                  data-testid="today-item"
                  data-tone={i.tone}
                  data-place={i.place}
                >
                  <span className={'mt-1.5 h-2 w-2 shrink-0 rounded-full ' + TONE_DOT[i.tone]} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={'block text-sm ' + (i.tone === 'urgent' ? 'font-medium text-bad' : 'text-cream')}>{i.title}</span>
                    <span className="block text-xs text-muted">{i.detail}</span>
                  </span>
                  <span className="shrink-0 text-muted" aria-hidden>
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
