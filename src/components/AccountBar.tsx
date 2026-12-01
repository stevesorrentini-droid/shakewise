'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';
import PlanBadge from './PlanBadge';
import { applyBillingPreviewParam } from '@/lib/billing';

/** Sign in with an emailed link, or show who's signed in. Hidden when accounts aren't set up. */
export default function AccountBar() {
  const { enabled, email, linkError, sendSignInLink, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  // Remember ?billing=preview / ?billing=off from any visit, even before signing in
  // (the sign-in email link brings you back without it).
  useEffect(() => applyBillingPreviewParam(window.location.search), []);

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
        <PlanBadge />
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(address.trim())) {
      setStatus('error');
      setMessage('Enter a valid email address.');
      return;
    }
    setStatus('sending');
    try {
      await sendSignInLink(address);
      setStatus('sent');
      setMessage(`Check ${address.trim()} for your sign-in link.`);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }

  // A sign-in link that didn't work opens the form with the reason, ready for a new link.
  const shownMessage = message || (status === 'idle' ? (linkError ?? '') : '');
  const isError = status === 'error' || (!message && Boolean(linkError));

  if (!open && !linkError) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-brass px-4 py-1.5 text-sm text-brass hover:bg-brass/10"
        data-testid="sign-in-open"
      >
        Sign in to save your prices
      </button>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex w-full max-w-md flex-col gap-2" data-testid="sign-in-form">
      <label className="text-sm text-muted" htmlFor="sign-in-email">
        We&apos;ll email you a link. No password needed.
      </label>
      <div className="flex gap-2">
        <input
          id="sign-in-email"
          type="email"
          autoComplete="email"
          placeholder="you@yourbar.com"
          className={inputClass}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          data-testid="sign-in-email"
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="shrink-0 rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
          data-testid="sign-in-submit"
        >
          {status === 'sending' ? 'Sending…' : 'Email me a link'}
        </button>
      </div>
      {shownMessage && (
        <p className={'text-sm ' + (isError ? 'text-bad' : 'text-good')} data-testid="sign-in-message">
          {shownMessage}
        </p>
      )}
    </form>
  );
}
