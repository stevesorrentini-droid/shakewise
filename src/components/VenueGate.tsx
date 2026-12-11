'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { clearPassAfterSignIn, hasReturnTo, wantsPassAfterSignIn } from '@/lib/return-to';
import { markVenuePicked, venuePicked } from '@/lib/venues';
import { useAuth } from './AuthProvider';
import { VENUE_JOINED_EVENT } from './JoinInvite';
import RoleChooser from './RoleChooser';
import ThePass from './ThePass';
import { useRole } from './useRole';
import { useVenue } from './VenueProvider';

/**
 * Signed in, the app is one venue's. Arriving signed in opens The Pass first, unless a venue was
 * already picked in this tab or the sign-in was started to do something (it goes straight back to
 * it). Signing in on the page shows The Pass only if it was started from the header: mid-task, it
 * never interrupts. Guests see the app as always.
 *
 * The first time The Pass would open, it asks "How do you use Shakewise?" instead. A bartender
 * never sees The Pass or the venue bar: straight to the calculator, on their one list.
 */
export default function VenueGate({ children }: { children: ReactNode }) {
  const { enabled, session } = useAuth();
  const venues = useVenue();
  const { role, choose } = useRole();
  const bartender = role === 'bartender';
  // Decided once, the moment we know whether this page opened signed in.
  const [passOpen, setPassOpen] = useState<boolean | null>(null);
  if (enabled && passOpen === null) setPassOpen(Boolean(session) && !venuePicked() && !hasReturnTo());
  // Signed in on this page (the code, or the link opened in another tab).
  const signedIn = Boolean(session);
  const [wasSignedIn, setWasSignedIn] = useState(signedIn);
  if (signedIn !== wasSignedIn) {
    setWasSignedIn(signedIn);
    if (signedIn && passOpen === false && wantsPassAfterSignIn() && !venuePicked()) setPassOpen(true);
  }

  // Switched from bartender to manager (account bar): The Pass, to see the venues.
  const [lastRole, setLastRole] = useState(role);
  if (role !== lastRole) {
    setLastRole(role);
    if (lastRole === 'bartender' && role === 'manager') {
      markVenuePicked(false);
      setPassOpen(true);
    }
  }

  // Just joined a venue from an invite link: go straight into it.
  useEffect(() => {
    const joined = () => {
      clearPassAfterSignIn();
      setPassOpen(false);
    };
    window.addEventListener(VENUE_JOINED_EVENT, joined);
    return () => window.removeEventListener(VENUE_JOINED_EVENT, joined);
  }, []);

  // The page below keeps the same place in the tree signed out, while venues load and once
  // signed in, so signing in mid-task (a dialog open, a report waiting) doesn't start it over.
  // Only switching venues starts it fresh.
  const venueId = session ? (venues.venue?.id ?? null) : null;
  const [mount, setMount] = useState<{ id: string | null; n: number }>({ id: venueId, n: 0 });
  if (venueId && venueId !== mount.id) setMount({ id: venueId, n: mount.id ? mount.n + 1 : mount.n });

  const showPass = Boolean(session) && Boolean(passOpen) && !bartender;
  if (showPass && role === null && venues.status === 'ready' && venues.venue) {
    return (
      <RoleChooser
        onChoose={async (picked) => {
          await choose(picked, 'first_sign_in');
          // A manager carries on to The Pass; a bartender goes straight to work.
          if (picked === 'bartender') {
            markVenuePicked(true);
            setPassOpen(false);
          }
        }}
      />
    );
  }
  if (showPass && venues.status === 'ready' && venues.venue) {
    return (
      <ThePass
        onOpen={(id) => {
          venues.open(id);
          clearPassAfterSignIn();
          setPassOpen(false);
        }}
      />
    );
  }
  if (showPass && venues.status !== 'error') return <p className="text-sm text-muted">Loading your venues…</p>;

  return (
    <div className="flex flex-col gap-6">
      {session && venues.status === 'error' && (
        <p className="text-sm text-bad" role="alert" data-testid="venues-error">
          Couldn&apos;t load your venues ({venues.error}).{' '}
          <button type="button" className="underline" onClick={venues.reload}>
            Try again
          </button>
        </p>
      )}
      {session && venues.venue && !bartender && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3" data-testid="venue-bar">
          <p className="min-w-0 truncate text-sm text-muted">
            <span className="mr-2 text-[11px] uppercase tracking-[0.2em] text-brass">Venue</span>
            <span className="font-serif text-xl text-cream" data-testid="venue-name">
              {venues.venue.name}
            </span>
          </p>
          <button
            type="button"
            onClick={() => {
              markVenuePicked(false);
              setPassOpen(true);
            }}
            className="rounded-md border border-brass px-3 py-1.5 text-sm text-brass hover:bg-brass/10"
            data-testid="open-the-pass"
          >
            {venues.venues.length > 1 ? 'Switch venue · The Pass' : 'The Pass'}
          </button>
        </div>
      )}
      <Fragment key={mount.n}>{children}</Fragment>
    </div>
  );
}
