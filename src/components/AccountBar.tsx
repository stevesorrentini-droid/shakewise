'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from './AuthProvider';
import PlanBadge from './PlanBadge';
import WelcomeSender from './WelcomeSender';
import SignInForm from './SignInForm';
import { useRole } from './useRole';
import { applyBillingPreviewParam } from '@/lib/billing';
import { applySignInPreviewParam } from '@/lib/sign-in-providers';
import { readPendingCode, subscribePendingCode, takeCodeFromUrl } from '@/lib/pro-codes';
import { track } from '@/lib/analytics';
import { SISTER } from '@/lib/app-switch';
import { useVenue } from './VenueProvider';

/** Sign in with an emailed link, or show who's signed in. Hidden when accounts aren't set up. */
export default function AccountBar() {
  const { enabled, email, linkError, linkSignedIn, dismissLinkSignedIn, signOut, signInOpen, openSignIn } = useAuth();

  // Remember ?billing=preview / ?billing=off from any visit, even before signing in
  // (the sign-in email link brings you back without it).
  // An invite link's Pro code (?code=…) waits until sign-in, then ProCode applies it.
  const pendingCode = useSyncExternalStore(subscribePendingCode, readPendingCode, () => null);
  useEffect(() => {
    applyBillingPreviewParam(window.location.search);
    applySignInPreviewParam(window.location.search);
    takeCodeFromUrl();
  }, []);

  if (!enabled) return null;

  const codeWaiting = !email && pendingCode && (
    <p className="max-w-xs text-sm text-good sm:text-right" data-testid="pro-code-waiting">
      You have a Shakewise Pro code ({pendingCode}). Sign in and it&apos;s added to your account.
    </p>
  );

  if (email) {
    return (
      <div className="flex flex-col items-start gap-2 sm:items-end" data-testid="account-signed-in">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted">
            Signed in as <span className="text-cream">{email}</span>
          </span>
          <SwitchApp />
          <button type="button" onClick={() => signOut()} className="-my-1 py-1 text-brass hover:underline" data-testid="sign-out">
            Sign out
          </button>
        </div>
        {linkSignedIn && (
          <p className="flex items-start gap-2 text-sm text-good" role="status" data-testid="link-signed-in">
            <span>You&apos;re signed in. Your prices and cocktails now save to your account.</span>
            <button type="button" onClick={dismissLinkSignedIn} className="text-muted hover:text-cream" aria-label="Dismiss">
              ×
            </button>
          </p>
        )}
        <RoleSwitch />
        <PlanBadge />
        <WelcomeSender />
      </div>
    );
  }

  const signIn =
    !signInOpen && !linkError ? (
      <button
        type="button"
        onClick={() => openSignIn('header')}
        className="rounded-full border border-brass px-4 py-1.5 text-sm text-brass hover:bg-brass/10"
        data-testid="sign-in-open"
      >
        Sign in to save your prices
      </button>
    ) : (
      <SignInForm from="header" autoFocus={signInOpen} />
    );
  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {codeWaiting}
      <div className="flex flex-wrap items-center gap-3">
        {!signInOpen && !linkError && <SwitchApp />}
        {signIn}
      </div>
    </div>
  );
}

/**
 * "Searwise ↗": opens the kitchen app. Signed in, it asks the server for a one-time pass so you
 * land there signed in, on the same venue; if that fails, Searwise opens anyway and asks you to
 * sign in. Hidden until NEXT_PUBLIC_SEARWISE_URL is set.
 */
function SwitchApp() {
  const { session } = useAuth();
  const { venue } = useVenue();
  const [busy, setBusy] = useState(false);
  if (!SISTER) return null;
  const sister = SISTER;
  // At least 24px tall, so it's easy to tap on a phone (tests/phone.spec.ts checks).
  const className = 'inline-flex min-h-7 items-center text-sm text-brass hover:underline';
  const title = `Open Searwise, the kitchen costing app${session ? ', signed in' : ''}`;

  if (!session) {
    return (
      <a href={sister.url} className={className} title={title} onClick={() => track('app_switch_started', { signed_in: false })} data-testid="app-switch">
        Searwise ↗
      </a>
    );
  }

  async function go() {
    setBusy(true);
    track('app_switch_started', { signed_in: true });
    let url = sister.url;
    try {
      const res = await fetch('/api/switch', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session!.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ venueId: venue?.id ?? null }),
      });
      const body = (await res.json().catch(() => null)) as { url?: string } | null;
      // Only ever the sister app's own address.
      if (res.ok && body?.url?.startsWith(`${sister.url}/#handoff=`)) url = body.url;
    } catch {
      // Network trouble: open Searwise anyway; it will ask you to sign in.
    }
    window.location.assign(url);
  }

  return (
    <button type="button" onClick={() => void go()} disabled={busy} className={'-my-1 disabled:opacity-60 ' + className} title={title} data-testid="app-switch">
      {busy ? 'Opening Searwise…' : 'Searwise ↗'}
    </button>
  );
}

/** Manager or bartender, chosen after the first sign-in; switched here any time. */
function RoleSwitch() {
  const { role, choose } = useRole();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!role) return null;
  const next = role === 'bartender' ? 'manager' : 'bartender';
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-testid="role-switch">
      <span data-testid="role-current">{role === 'bartender' ? 'Bartender view' : 'Manager view'}</span>
      <span aria-hidden>·</span>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await choose(next, 'account');
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not switch. Try again.');
          } finally {
            setBusy(false);
          }
        }}
        className="-my-1 min-h-6 py-1 text-brass hover:underline disabled:opacity-50"
        data-testid="role-switch-button"
      >
        {busy ? 'Switching…' : next === 'manager' ? 'Run a bar? Switch to manager view' : 'Just you? Switch to bartender view'}
      </button>
      {error && (
        <span className="text-bad" role="alert">
          {error}
        </span>
      )}
    </p>
  );
}
