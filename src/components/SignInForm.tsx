'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import type { SignInSource } from '@/lib/analytics';
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';

/**
 * Email in, sign-in link out. Used at the top of the page, in the "Not saved yet" bar and for
 * the menu report, so asking for an email is one step wherever someone decides to sign up.
 */
export default function SignInForm({
  from,
  intro,
  sentNote,
  onSent,
  testIdPrefix = 'sign-in',
  autoFocus = false,
}: {
  from: SignInSource;
  intro?: ReactNode;
  /** Extra line after "Check you@bar.com for your sign-in link." */
  sentNote?: string;
  /** Runs once the link is on its way, with the address it went to. */
  onSent?: (email: string) => void;
  testIdPrefix?: string;
  autoFocus?: boolean;
}) {
  const { linkError, sendSignInLink } = useAuth();
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const email = address.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setStatus('error');
      setMessage('Enter a valid email address.');
      return;
    }
    setStatus('sending');
    try {
      await sendSignInLink(email, from);
      setStatus('sent');
      setMessage([`Check ${email} for your sign-in link.`, sentNote].filter(Boolean).join(' '));
      onSent?.(email);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }

  // A sign-in link that didn't work shows its reason in the main form, ready for a new link.
  const showLinkError = testIdPrefix === 'sign-in' && status === 'idle' && !message && linkError;
  const shownMessage = message || (showLinkError ? linkError : '');
  const isError = status === 'error' || Boolean(showLinkError);
  const id = `${testIdPrefix}-email`;

  return (
    <form onSubmit={submit} noValidate className="flex w-full max-w-md flex-col gap-2" data-testid={`${testIdPrefix}-form`}>
      <label className="text-sm text-muted" htmlFor={id}>
        {intro ?? <>We&apos;ll email you a link. No password needed.</>}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="email"
          autoComplete="email"
          inputMode="email"
          enterKeyHint="send"
          placeholder="you@yourbar.com"
          className={inputClass}
          value={address}
          // Focus only when someone asked for the form; never steal it on page load.
          autoFocus={autoFocus}
          onChange={(e) => setAddress(e.target.value)}
          data-testid={id}
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="shrink-0 rounded-md bg-brass px-4 py-2 text-sm font-medium text-ink disabled:opacity-60"
          data-testid={`${testIdPrefix}-submit`}
        >
          {status === 'sending' ? 'Sending…' : 'Email me a link'}
        </button>
      </div>
      {shownMessage && (
        <p className={'text-sm ' + (isError ? 'text-bad' : 'text-good')} data-testid={`${testIdPrefix}-message`} role="status">
          {shownMessage}
        </p>
      )}
    </form>
  );
}
