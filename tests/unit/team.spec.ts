import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  canRemove,
  inviteLife,
  invitableRoles,
  inviteUrl,
  normalizeInviteToken,
  type TeamMember,
} from '../../src/lib/team';
import { canEditVenue, chooseVenue, firstOwnedVenueId, withRoles } from '../../src/lib/venues';
import { venueAccessFor } from '../../src/lib/server/venue';
import { hasProAccess } from '../../src/lib/server/pro';

const ME = 'me';
const row = (id: string, user_id: string, created_at: string) => ({ id, user_id, name: id, last_view: null, last_active_at: null, created_at });

test.describe('Venues with roles', () => {
  test('your own venues come first, then the ones you joined, each with your role', () => {
    const rows = [
      row('their-bar', 'owner-2', '2026-01-01'),
      row('mine-1', ME, '2026-02-01'),
      row('stranger', 'owner-3', '2026-01-05'),
      row('mine-2', ME, '2026-03-01'),
      row('staff-bar', 'owner-4', '2026-01-02'),
    ];
    const venues = withRoles(rows, ME, [
      { venue_id: 'their-bar', role: 'manager' },
      { venue_id: 'staff-bar', role: 'staff' },
    ]);
    expect(venues.map((v) => [v.id, v.role])).toEqual([
      ['mine-1', 'owner'],
      ['mine-2', 'owner'],
      ['their-bar', 'manager'],
      ['staff-bar', 'staff'],
    ]);
    // A venue that came back with no membership (it can't, but if it did) is left out.
    expect(venues.some((v) => v.id === 'stranger')).toBe(false);
  });

  test("the first venue you own takes your device's data; a shared one never does", () => {
    const venues = withRoles([row('shared', 'boss', '2025-01-01'), row('mine', ME, '2026-01-01')], ME, [{ venue_id: 'shared', role: 'manager' }]);
    expect(firstOwnedVenueId(venues)).toBe('mine');
    expect(firstOwnedVenueId([{ id: 'x', role: 'staff' }])).toBeNull();
    // With nothing remembered, your own venue opens first.
    expect(chooseVenue(venues, null)).toBe('mine');
    expect(chooseVenue(venues, 'shared')).toBe('shared');
  });

  test('Staff change nothing; owners, Managers and guests (no venue) can', () => {
    expect(canEditVenue({ role: 'owner' })).toBe(true);
    expect(canEditVenue({ role: 'manager' })).toBe(true);
    expect(canEditVenue({ role: 'staff' })).toBe(false);
    expect(canEditVenue(null)).toBe(true);
  });
});

test.describe('Invites', () => {
  test('an owner invites either role, a Manager only Staff, Staff nobody', () => {
    expect(invitableRoles('owner')).toEqual(['manager', 'staff']);
    expect(invitableRoles('manager')).toEqual(['staff']);
    expect(invitableRoles('staff')).toEqual([]);
    expect(invitableRoles(null)).toEqual([]);
  });

  test('who can remove whom: never the owner; a Manager removes Staff; anyone leaves', () => {
    const m = (user_id: string, role: TeamMember['role']): TeamMember => ({ user_id, role, email: `${user_id}@x.com`, joined_at: '' });
    expect(canRemove('owner', m('a', 'manager'), 'boss')).toBe(true);
    expect(canRemove('owner', m('boss', 'owner'), 'boss')).toBe(false);
    expect(canRemove('manager', m('s', 'staff'), 'mgr')).toBe(true);
    expect(canRemove('manager', m('m2', 'manager'), 'mgr')).toBe(false);
    expect(canRemove('staff', m('s2', 'staff'), 's1')).toBe(false);
    expect(canRemove('staff', m('s1', 'staff'), 's1')).toBe(true);
  });

  test('link tokens are letters and digits only, and the link opens the app with ?join=', () => {
    expect(normalizeInviteToken(' a1b2c3d4e5f60718293a4b5c6d7e8f90 ')).toBe('a1b2c3d4e5f60718293a4b5c6d7e8f90');
    expect(normalizeInviteToken('abc')).toBeNull();
    expect(normalizeInviteToken('abc123"><script>')).toBeNull();
    expect(normalizeInviteToken(42)).toBeNull();
    expect(inviteUrl('https://www.shakewise.app/', 'tok123')).toBe('https://www.shakewise.app/?join=tok123');
  });

  test("how long a link has left, in words", () => {
    const now = Date.parse('2026-12-09T12:00:00Z');
    expect(inviteLife('2026-12-16T12:00:00Z', now)).toBe('Works for 7 more days');
    expect(inviteLife('2026-12-10T13:00:00Z', now)).toBe('Works for 1 more day');
    expect(inviteLife('2026-12-09T17:30:00Z', now)).toBe('Works for 5 more hours');
    expect(inviteLife('2026-12-09T12:30:00Z', now)).toBe('Works for about an hour more');
    expect(inviteLife('2026-12-09T11:00:00Z', now)).toBe('Expired');
  });
});

/** Just enough of the server's database client: from().select().eq().in().order().limit(), awaited. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>): SupabaseClient {
  function query(rows: Record<string, unknown>[]) {
    let out = rows;
    const q = {
      select: () => q,
      eq: (col: string, v: unknown) => ((out = out.filter((r) => r[col] === v)), q),
      in: (col: string, vs: unknown[]) => ((out = out.filter((r) => vs.includes(r[col]))), q),
      order: () => q,
      limit: (n: number) => ((out = out.slice(0, n)), q),
      then: (resolve: (r: { data: Record<string, unknown>[]; error: null }) => unknown) => resolve({ data: out, error: null }),
    };
    return q;
  }
  return { from: (t: string) => query(tables[t] ?? []) } as unknown as SupabaseClient;
}

const req = (venue?: string) => new Request('https://x', { headers: venue ? { 'x-shakewise-venue': venue } : {} });

test.describe('Server: which venue a request is for', () => {
  const db = fakeDb({
    venues: [
      { id: 'mine', user_id: 'me', created_at: '1' },
      { id: 'boss-bar', user_id: 'boss', created_at: '0' },
      { id: 'other', user_id: 'stranger', created_at: '0' },
    ],
    venue_members: [{ venue_id: 'boss-bar', user_id: 'me', role: 'staff' }],
  });

  test('your own venue, a venue you joined (with your role), never anyone else’s', async () => {
    expect(await venueAccessFor(req('mine'), db, 'me')).toEqual({ id: 'mine', role: 'owner' });
    expect(await venueAccessFor(req('boss-bar'), db, 'me')).toEqual({ id: 'boss-bar', role: 'staff' });
    expect(await venueAccessFor(req('other'), db, 'me')).toBeNull();
    // No header: your own first venue, never a shared one.
    expect(await venueAccessFor(req(), db, 'me')).toEqual({ id: 'mine', role: 'owner' });
  });
});

test.describe('Server: Pro belongs to the venue', () => {
  const old = process.env.NEXT_PUBLIC_BILLING_STARTS;
  test.beforeAll(() => {
    process.env.NEXT_PUBLIC_BILLING_STARTS = '2020-01-01T00:00:00Z';
  });
  test.afterAll(() => {
    process.env.NEXT_PUBLIC_BILLING_STARTS = old;
  });

  const later = new Date(Date.now() + 86_400_000).toISOString();
  const base = { venues: [{ id: 'bar', user_id: 'boss' }, { id: 'mine', user_id: 'me' }] };

  test("a teammate gets the venue's paid plan, whoever pays", async () => {
    const db = fakeDb({ ...base, subscriptions: [{ venue_id: 'bar', user_id: 'boss', status: 'active' }] });
    expect(await hasProAccess(db, 'me', 'bar')).toBe(true);
    expect(await hasProAccess(db, 'me', 'mine')).toBe(false);
  });

  test("a Searwise-only plan on the venue isn't Shakewise Pro; the both-apps plan is", async () => {
    const plan = (product: string | null) => fakeDb({ ...base, subscriptions: [{ venue_id: 'bar', user_id: 'boss', status: 'active', product }] });
    expect(await hasProAccess(plan('searwise'), 'me', 'bar')).toBe(false);
    expect(await hasProAccess(plan('bundle'), 'me', 'bar')).toBe(true);
    expect(await hasProAccess(plan(null), 'me', 'bar')).toBe(true);
  });

  test("the owner's Pro code covers the team; a teammate's own code still counts for them", async () => {
    expect(await hasProAccess(fakeDb({ ...base, pro_codes: [{ redeemed_by: 'boss', pro_until: later }] }), 'me', 'bar')).toBe(true);
    expect(await hasProAccess(fakeDb({ ...base, pro_codes: [{ redeemed_by: 'me', pro_until: later }] }), 'me', 'bar')).toBe(true);
    expect(await hasProAccess(fakeDb({ ...base, pro_codes: [{ redeemed_by: 'someone', pro_until: later }] }), 'me', 'bar')).toBe(false);
  });
});
