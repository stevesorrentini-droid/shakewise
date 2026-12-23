'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import type { SignInSource } from '@/lib/analytics';
import { useAuth } from './AuthProvider';
import { inputClass } from './ui';
import { inAppBrowserName } from '@/lib/sign-in-link';
import { SPAM_HINT } from '@/lib/inbox-hint';
import { rememberReturnTo } from '@/lib/return-to';
import { enabledProviders, PROVIDER_LABEL, providersKey, type SignInProvider } from '@/lib/sign-in-providers';

const noSubscription = () => () => {};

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
  const { linkError, sendSignInLink, verifyCode, signInWithProvider } = useAuth();
  // Known only in the browser (settings, preview switch, which app's browser this is).
  const providers = useSyncExternalStore(
    noSubscription,
    () => providersKey(navigator.userAgent, inAppBrowserName),
    () => '',
  )
    .split(',')
    .filter(Boolean) as SignInProvider[];
  const browserApp = useSyncExternalStore(noSubscription, () => inAppBrowserName(navigator.userAgent), () => null);
  const googleLeftOut = browserApp !== null && enabledProviders().includes('google');
  const [going, setGoing] = useState<SignInProvider | null>(null);
  // When the form opens on request (a dialog), bring the email box and its button fully into view.
  // On a small phone, or with larger text, they can start just below the fold of a scrolling dialog.
  const emailRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => emailRow.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);
  const [providerError, setProviderError] = useState('');

  async function continueWith(provider: SignInProvider) {
    setGoing(provider);
    setProviderError('');
    try {
      rememberReturnTo(from);
      await signInWithProvider(provider, from);
      // The page now goes to Google or Apple; the button stays busy until it does.
    } catch (err) {
      setGoing(null);
      setProviderError(err instanceof Error ? err.message : 'Try again, or use your email.');
    }
  }
  const [address, setAddress] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState('');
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
      rememberReturnTo(from);
      await sendSignInLink(email, from);
      setStatus('sent');
      setSentTo(email);
      setMessage([`Check ${email} for your sign-in link.`, sentNote].filter(Boolean).join(' '));
      onSent?.(email);
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    }
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    setCodeError('');
    try {
      await verifyCode(sentTo, code, from);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'That code didn’t work. Try again.');
    } finally {
      setChecking(false);
    }
  }

  // A sign-in link that didn't work shows its reason in the main form, ready for a new link.
  const showLinkError = testIdPrefix === 'sign-in' && status === 'idle' && !message && linkError;
  const shownMessage = message || (showLinkError ? linkError : '');
  const isError = status === 'error' || Boolean(showLinkError);
  const id = `${testIdPrefix}-email`;
  // Only read once the link is sent (after a tap), so it never differs from the server's page.
  const inApp = status === 'sent' && typeof navigator !== 'undefined' ? inAppBrowserName(navigator.userAgent) : null;

  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      {status !== 'sent' && providers.length > 0 && (
        <div className="flex flex-col gap-2" data-testid={`${testIdPrefix}-providers`}>
          {providers.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void continueWith(p)}
              disabled={going !== null}
              className={
                p === 'apple'
                  ? 'w-full rounded-md bg-cream px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-60'
                  : 'w-full rounded-md border border-cream/70 bg-raised px-4 py-2.5 text-sm font-medium text-cream hover:border-cream disabled:opacity-60'
              }
              data-testid={`${testIdPrefix}-${p}`}
            >
              {going === p ? 'Opening…' : PROVIDER_LABEL[p]}
            </button>
          ))}
          {providerError && (
            <p className="text-sm text-bad" role="alert" data-testid={`${testIdPrefix}-provider-error`}>
              {providerError}
            </p>
          )}
          <p className="flex items-center gap-3 text-xs text-muted" aria-hidden>
            <span className="h-px flex-1 bg-line" />
            or use your email
            <span className="h-px flex-1 bg-line" />
          </p>
        </div>
      )}
      {status !== 'sent' && googleLeftOut && (
        <p className="text-xs text-muted" data-testid={`${testIdPrefix}-google-in-app`}>
          Google sign-in doesn&apos;t work inside {browserApp}&apos;s browser. Use your email below, or tap ••• and choose Open in
          browser to use Google.
        </p>
      )}
      <form onSubmit={submit} noValidate className="flex w-full flex-col gap-2" data-testid={`${testIdPrefix}-form`}>
        <label className="text-sm text-muted" htmlFor={id}>
          {intro ?? <>We&apos;ll email you a link and a code. No password needed.</>}
        </label>
        <div className="flex gap-2" ref={emailRow}>
          <input
            id={id}
            type="email"
            autoComplete="email"
            inputMode="email"
            enterKeyHint="send"
            placeholder="you@yourbar.com"
            // min-w-0 lets the box narrow beside the button instead of pushing past a 320 px screen.
            className={inputClass + ' min-w-0'}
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
      {status === 'sent' && (
        // The code signs in right here, whichever app or device the email was opened in.
        <form onSubmit={submitCode} noValidate className="flex flex-col gap-2" data-testid={`${testIdPrefix}-code-form`}>
          {inApp ? (
            <p className="rounded-md border border-brass/60 bg-brass/10 px-3 py-2 text-sm text-cream" data-testid={`${testIdPrefix}-in-app`}>
              You&apos;re in {inApp}&apos;s browser. The link in the email opens a different browser, so type the
              6-digit code from the email here instead.
            </p>
          ) : null}
          <label className="text-sm text-muted" htmlFor={`${testIdPrefix}-code`}>
            {inApp ? 'Code from the email' : 'Type the code from the email here, or tap the link in it.'}
          </label>
          <div className="flex gap-2">
            <input
              id={`${testIdPrefix}-code`}
              className={inputClass + ' tracking-[0.3em]'}
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              placeholder="123456"
              maxLength={12}
              value={code}
              autoFocus={Boolean(inApp)}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
              data-testid={`${testIdPrefix}-code`}
            />
            <button
              type="submit"
              disabled={checking}
              className="shrink-0 rounded-md border border-brass px-4 py-2 text-sm font-medium text-brass disabled:opacity-60"
              data-testid={`${testIdPrefix}-code-submit`}
            >
              {checking ? 'Checking…' : 'Sign in'}
            </button>
          </div>
          {codeError && (
            <p className="text-sm text-bad" data-testid={`${testIdPrefix}-code-error`} role="alert">
              {codeError}
            </p>
          )}
          <p className="text-xs text-muted" data-testid={`${testIdPrefix}-spam-hint`}>
            {SPAM_HINT}
          </p>
        </form>
      )}
    </div>
  );
}
