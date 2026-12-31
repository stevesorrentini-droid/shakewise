'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { openSister, SISTER } from '@/lib/app-switch';
import { coversShakewise, isProStatus } from '@/lib/billing';
import { fromCocktailRow, type CocktailRow } from '@/lib/cocktails';
import { formatMoney } from '@/lib/costing';
import { toCount } from '@/lib/inventory-db';
import {
  byVenue,
  glanceFor,
  kitchenGlance,
  kitchensByVenue,
  kitchenSummary,
  viewLabel,
  whenText,
  type Glance,
  type KitchenData,
  type KitchenGlance,
  type VenueData,
} from '@/lib/pass';
import { toItem } from '@/lib/price-list';
import { getSupabase } from '@/lib/supabase';
import { ROLE_LABELS } from '@/lib/team';
import { MAX_VENUE_NAME, type Venue } from '@/lib/venues';
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';
import { useVenue } from './VenueProvider';
import ToastConnect from './ToastConnect';
import VenueTeam from './VenueTeam';

type Loaded = { data: Map<string, VenueData>; onPro: Set<string> };

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * Each venue's kitchen in Searwise (same account, same venues), when the switch to Searwise is on.
 * Loaded on its own, so it never holds up the bar glances; any trouble here just leaves the
 * kitchen lines out.
 */
async function loadKitchens(): Promise<Map<string, KitchenData>> {
  const db = getSupabase();
  if (!db || !SISTER) return new Map();
  try {
    const [ingredients, dishes, counts] = await Promise.all([
      db.from('food_ingredients').select('venue_id'),
      db.from('food_dishes').select('venue_id, kind'),
      db.from('food_counts').select('venue_id, counted_at, lines').order('counted_at', { ascending: false }).limit(300),
    ]);
    if (ingredients.error || dishes.error || counts.error) return new Map();
    return kitchensByVenue(ingredients.data ?? [], dishes.data ?? [], counts.data ?? []);
  } catch {
    return new Map();
  }
}

/** Every venue's bottles, cocktails, counts and plan, in four requests (your rows only). */
async function loadAll(): Promise<Loaded> {
  const db = getSupabase();
  if (!db) throw new Error('Accounts are not available right now.');
  const [items, cocktails, counts, subs] = await Promise.all([
    db.from('price_items').select('*'),
    db
      .from('cocktails')
      .select('id, name, ingredients, sell_price, target_pct, spec, batch, batch_plans, venue_id, updated_at')
      .order('updated_at', { ascending: false }),
    db.from('inventory_counts').select('*').order('counted_at', { ascending: false }).limit(300),
    db.from('subscriptions').select('*'),
  ]);
  const failed = [items, cocktails, counts].find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const itemsBy = byVenue((items.data ?? []) as Record<string, unknown>[]);
  const cocktailsBy = byVenue((cocktails.data ?? []) as (CocktailRow & { venue_id: string })[]);
  const countsBy = byVenue((counts.data ?? []) as Record<string, unknown>[]);
  const ids = new Set([...itemsBy.keys(), ...cocktailsBy.keys(), ...countsBy.keys()]);
  const data = new Map<string, VenueData>();
  for (const id of ids) {
    data.set(id, {
      items: (itemsBy.get(id) ?? []).map(toItem),
      cocktails: (cocktailsBy.get(id) ?? []).map(fromCocktailRow),
      counts: (countsBy.get(id) ?? []).map(toCount),
    });
  }
  const onPro = new Set(
    ((subs.data ?? []) as { venue_id: string | null; status: string; product?: string | null }[]).filter((s) => s.venue_id && isProStatus(s.status) && coversShakewise(s)).map((s) => s.venue_id as string),
  );
  return { data, onPro };
}

const EMPTY: VenueData = { items: [], cocktails: [], counts: [] };

/**
 * The Pass: every venue, each with a glance at what was last worked on there. Pick one to open it.
 * Shown after signing in, and from the venue bar any time.
 */
export default function ThePass({ onOpen }: { onOpen: (id: string) => void }) {
  const { venues, venue: openVenue, add, reload } = useVenue();
  const { session } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [kitchenData, setKitchenData] = useState<Map<string, KitchenData> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    // The venues' "last open" changes as you work: read them again whenever The Pass opens.
    reload();
    let cancelled = false;
    loadAll()
      .then((l) => !cancelled && setLoaded(l))
      .catch((e: Error) => !cancelled && setError(e.message));
    void loadKitchens().then((k) => !cancelled && setKitchenData(k));
    track('the_pass_viewed', { venues: venues.length });
    return () => {
      cancelled = true;
    };
    // Once per visit to The Pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function open(id: string) {
    track('venue_opened', { from: 'the_pass', venues: venues.length });
    onOpen(id);
  }

  /** Opens this venue's kitchen in Searwise, signed in. */
  function openKitchen(id: string) {
    track('app_switch_started', { signed_in: Boolean(session), from: 'the_pass' });
    void openSister(session?.access_token ?? null, id);
  }

  const kitchens = kitchenData ? new Map(venues.map((v) => [v.id, kitchenGlance(kitchenData.get(v.id))])) : null;
  // One quiet invite for venues without a kitchen in Searwise; never one per card.
  const invite = Boolean(SISTER && kitchens && venues.some((v) => !kitchens.get(v.id)));

  return (
    <section className="flex flex-col gap-6" data-testid="the-pass">
      <div>
        <span className="text-xs uppercase tracking-[0.3em] text-brass">The Pass</span>
        <h2 className="mt-1 font-serif text-4xl text-cream">Where are we working?</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Every venue at a glance, right where you left it. Pick one to open it.</p>
      </div>
      {error && (
        <p className="text-sm text-bad" role="alert" data-testid="the-pass-error">
          Couldn&apos;t load the glances: {error}
        </p>
      )}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {venues.map((v) => (
          <li key={v.id} className="min-w-0">
            {editing === v.id ? (
              <EditVenue
                venue={v}
                // You always keep one venue of your own.
                canDelete={v.role === 'owner' && venues.filter((x) => x.role === 'owner').length > 1}
                onPro={Boolean(loaded?.onPro.has(v.id))}
                onDone={() => setEditing(null)}
              />
            ) : (
              <VenueCard
                venue={v}
                current={v.id === openVenue?.id}
                glance={loaded ? glanceFor(loaded.data.get(v.id) ?? EMPTY, v.last_view) : null}
                kitchen={kitchens?.get(v.id) ?? null}
                onKitchen={() => openKitchen(v.id)}
                onOpen={() => open(v.id)}
                onEdit={() => setEditing(v.id)}
              />
            )}
          </li>
        ))}
        <li className="min-w-0">
          <AddVenue
            onAdd={async (name) => {
              const venue = await add(name);
              track('venue_added', { venues: venues.length + 1 });
              return venue;
            }}
          />
        </li>
      </ul>
      {invite && (
        <p className="text-sm text-muted" data-testid="pass-kitchen-invite">
          Run a kitchen too? Cost plates, sub-recipes and food inventory in Searwise, with this same account.{' '}
          <button
            type="button"
            onClick={() => openKitchen(openVenue?.id ?? venues[0]?.id ?? '')}
            className="inline-flex min-h-7 items-center text-brass hover:underline"
            data-testid="pass-kitchen-invite-open"
          >
            Open Searwise ↗
          </button>
        </p>
      )}
    </section>
  );
}

function VenueCard({
  venue,
  current,
  glance,
  kitchen,
  onOpen,
  onEdit,
  onKitchen,
}: {
  venue: Venue;
  current: boolean;
  glance: Glance | null;
  /** The venue's kitchen in Searwise, or null when it has none (or the switch is off). */
  kitchen: KitchenGlance | null;
  onOpen: () => void;
  onEdit: () => void;
  onKitchen: () => void;
}) {
  const where = viewLabel(venue.last_view);
  const when = whenText(venue.last_active_at);
  return (
    <div
      className={'relative flex h-full flex-col gap-4 rounded-xl border bg-panel p-5 transition-colors hover:border-brass ' + (current ? 'border-brass/70' : 'border-line')}
      data-testid="venue-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-serif text-2xl text-cream" data-testid="venue-card-name">
            {venue.name}
          </h3>
          <p className="text-xs text-muted" data-testid="venue-card-last">
            {where && when ? `Last on ${where}, ${when}` : 'Not opened yet'}
          </p>
          {venue.role !== 'owner' && (
            <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-brass" data-testid="venue-card-role">
              Shared with you · {ROLE_LABELS[venue.role]}
            </p>
          )}
        </div>
        <button type="button" onClick={onEdit} className="relative z-10 -m-1 p-1 text-xs text-muted hover:text-cream" data-testid="venue-card-edit">
          {venue.role === 'staff' ? 'Team' : 'Edit · Team'}
        </button>
      </div>
      <GlanceView glance={glance} />
      {kitchen && (
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3" data-testid="venue-card-kitchen">
          <p className="min-w-0 text-xs text-muted">
            <span className="uppercase tracking-[0.18em]">Kitchen</span> · <span data-testid="kitchen-summary">{kitchenSummary(kitchen)}</span>
            <span data-testid="kitchen-count">
              {kitchen.lastCount ? ` · counted ${whenText(kitchen.lastCount.at)}, ${formatMoney(kitchen.lastCount.value)} on hand` : ' · no count yet'}
            </span>
          </p>
          {/* Above the card's own "open" layer, so it opens the kitchen, not the bar. */}
          <button
            type="button"
            onClick={onKitchen}
            className="relative z-10 inline-flex min-h-7 shrink-0 items-center text-sm font-medium text-brass hover:underline"
            aria-label={`Open ${venue.name}'s kitchen in Searwise`}
            data-testid="venue-card-kitchen-open"
          >
            Kitchen ↗
          </button>
        </div>
      )}
      {/* The whole card opens the venue. */}
      <button
        type="button"
        onClick={onOpen}
        className="mt-auto -mx-2 self-start px-2 py-2 text-sm font-medium text-brass after:absolute after:inset-0 after:rounded-xl after:content-['']"
        data-testid="venue-card-open"
        aria-label={`Open ${venue.name}`}
      >
        Open →
      </button>
    </div>
  );
}

function Big({ label, value, sub, tone = 'cream', testId }: { label: string; value: string; sub: string; tone?: 'cream' | 'good' | 'bad'; testId: string }) {
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-cream';
  return (
    <div data-testid={testId}>
      <p className="text-[11px] uppercase tracking-[0.18em] text-muted">{label}</p>
      <p className={`font-serif text-4xl ${color}`} data-testid="glance-value">
        {value}
      </p>
      <p className="mt-0.5 text-xs text-muted" data-testid="glance-sub">
        {sub}
      </p>
    </div>
  );
}

function GlanceView({ glance }: { glance: Glance | null }) {
  if (!glance) return <p className="h-[88px] text-sm text-muted">Loading the glance…</p>;
  if (glance.kind === 'empty') {
    return <Big label="Nothing here yet" value="—" sub="Open it and start with your bottles." testId="glance-empty" />;
  }
  if (glance.kind === 'cocktail') {
    const over = glance.pct !== null && glance.pct > glance.target + 1e-9;
    return (
      <Big
        label={`Last cocktail · ${glance.name}`}
        value={glance.pct !== null ? pct(glance.pct) : glance.cost !== null ? formatMoney(glance.cost) : '—'}
        sub={
          glance.pct !== null
            ? `${formatMoney(glance.cost ?? 0)} a drink · target ${Math.round(glance.target * 100)}%`
            : glance.cost !== null
              ? 'Cost a drink · add a menu price for its cost %'
              : 'Add prices to see what it costs'
        }
        tone={glance.pct === null ? 'cream' : over ? 'bad' : 'good'}
        testId="glance-cocktail"
      />
    );
  }
  if (glance.kind === 'batch') {
    const whole = Math.floor(glance.drinks + 0.05);
    return (
      <Big
        label={`Last batch · ${glance.name}`}
        value={`${whole} drink${whole === 1 ? '' : 's'}`}
        sub={glance.summary}
        testId="glance-batch"
      />
    );
  }
  const c = glance.cost;
  if (c.kind === 'pct') {
    return (
      <Big
        label="Beverage cost"
        value={pct(c.pct)}
        sub={`${formatMoney(c.used)} used · ${formatMoney(c.sales)} sales · ${shortDate(c.from)} – ${shortDate(c.to)}`}
        testId="glance-cost"
      />
    );
  }
  if (c.kind === 'used') {
    return (
      <Big
        label="Went out of the bottles"
        value={formatMoney(c.used)}
        sub={`${shortDate(c.from)} – ${shortDate(c.to)} · add sales for beverage cost %`}
        testId="glance-cost"
      />
    );
  }
  if (c.kind === 'nothing-used') {
    const when = shortDate(c.from) === shortDate(c.to) ? shortDate(c.to) : `${shortDate(c.from)} – ${shortDate(c.to)}`;
    return (
      <Big
        label="On the shelf"
        value={formatMoney(c.value)}
        sub={`Nothing used between your last two counts (${when}). Count again in a few days to see your cost.`}
        testId="glance-cost"
      />
    );
  }
  if (c.kind === 'shelf') {
    return <Big label="On the shelf" value={formatMoney(c.value)} sub={`Counted ${shortDate(c.at)} · count again for beverage cost %`} testId="glance-cost" />;
  }
  return <Big label="Beverage cost" value="—" sub="Count your bar twice to see it." testId="glance-cost" />;
}

function AddVenue({ onAdd }: { onAdd: (name: string) => Promise<Venue> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-full min-h-[180px] w-full items-center justify-center rounded-xl border border-dashed border-line p-5 text-brass hover:border-brass"
        data-testid="venue-add-open"
      >
        + Add a venue
      </button>
    );
  }
  return (
    <form
      className="flex h-full min-h-[180px] flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onAdd(name);
          setName('');
          setOpen(false);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not add the venue.');
        } finally {
          setBusy(false);
        }
      }}
      data-testid="venue-add-form"
    >
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        New venue
        <input
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_VENUE_NAME}
          placeholder="The Rooftop"
          autoFocus
          data-testid="venue-add-name"
        />
      </label>
      <p className="text-xs text-muted">It starts empty: its own bottles, cocktails, counts and plan.</p>
      {error && (
        <p className="text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="mt-auto flex gap-2">
        <button type="submit" disabled={busy || !name.trim()} className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-50" data-testid="venue-add-save">
          {busy ? 'Adding…' : 'Add venue'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-2 text-sm text-muted hover:text-cream">
          Cancel
        </button>
      </div>
    </form>
  );
}

function EditVenue({ venue, canDelete, onPro, onDone }: { venue: Venue; canDelete: boolean; onPro: boolean; onDone: () => void }) {
  const { rename, remove, forget } = useVenue();
  const canRename = venue.role !== 'staff';
  const [name, setName] = useState(venue.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  return (
    <form
      className="flex h-full flex-col gap-3 rounded-xl border border-brass/60 bg-panel p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => rename(venue.id, name));
      }}
      data-testid="venue-edit"
    >
      {canRename ? (
        <label className="flex flex-col gap-1.5 text-sm text-muted">
          Venue name
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_VENUE_NAME} autoFocus data-testid="venue-edit-name" />
        </label>
      ) : (
        <h3 className="truncate font-serif text-2xl text-cream">{venue.name}</h3>
      )}
      {error && (
        <p className="text-sm text-bad" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canRename && (
          <button type="submit" disabled={busy || !name.trim()} className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-50" data-testid="venue-edit-save">
            Save
          </button>
        )}
        <button type="button" onClick={onDone} className="rounded-md px-3 py-2 text-sm text-muted hover:text-cream" data-testid="venue-edit-close">
          {canRename ? 'Cancel' : 'Close'}
        </button>
      </div>
      <VenueTeam
        venue={venue}
        onLeft={() => {
          forget(venue.id);
          onDone();
        }}
      />
      <ToastConnect venue={venue} />
      {canDelete && (
        <div className="mt-auto border-t border-line pt-3 text-sm">
          {onPro ? (
            <p className="text-xs text-muted" data-testid="venue-delete-blocked">
              This venue is on Pro. Cancel its plan in Manage billing before deleting it, so it isn&apos;t charged.
            </p>
          ) : confirming ? (
            <div className="flex flex-col gap-2">
              <p className="text-bad">Delete {venue.name} and all its bottles, cocktails, batches and counts? This can&apos;t be undone.</p>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => void run(() => remove(venue.id))} className="rounded-md bg-bad px-3 py-2 text-sm font-medium text-ink" data-testid="venue-delete-confirm">
                  Delete for good
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-3 py-2 text-sm text-muted hover:text-cream">
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-xs text-muted hover:text-bad" data-testid="venue-delete">
              Delete this venue
            </button>
          )}
        </div>
      )}
    </form>
  );
}
