'use client';

import { useEffect, useState } from 'react';
import { useAuth } from './AuthProvider';
import PlanBadge from './PlanBadge';
import SignInForm from './SignInForm';
import { useRole } from './useRole';
import { applyBillingPreviewParam } from '@/lib/billing';
import { applySignInPreviewParam } from '@/lib/sign-in-providers';

/** Sign in with an emailed link, or show who's signed in. Hidden when accounts aren't set up. */
export default function AccountBar() {
  const { enabled, email, linkError, linkSignedIn, dismissLinkSignedIn, signOut, signInOpen, openSignIn } = useAuth();

  // Remember ?billing=preview / ?billing=off from any visit, even before signing in
  // (the sign-in email link brings you back without it).
  useEffect(() => {
    applyBillingPreviewParam(window.location.search);
    applySignInPreviewParam(window.location.search);
  }, []);

  if (!enabled) return null;

  if (email) {
    return (
      <div className="flex flex-col items-start gap-2 sm:items-end" data-testid="account-signed-in">
        <div className="flex items-center gap-3 text-sm">
          <span className="text-muted">
            Signed in as <span className="text-cream">{email}</span>
          </span>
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
      </div>
    );
  }

  if (!signInOpen && !linkError) {
    return (
      <button
        type="button"
        onClick={() => openSignIn('header')}
        className="rounded-full border border-brass px-4 py-1.5 text-sm text-brass hover:bg-brass/10"
        data-testid="sign-in-open"
      >
        Sign in to save your prices
      </button>
    );
  }

  return <SignInForm from="header" autoFocus={signInOpen} />;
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
