'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import SignInForm from './SignInForm';

/**
 * Signed out with bottles on the list: they're only kept until the tab closes. This says so,
 * takes an email right here (no scrolling to the top), and warns before the tab is closed.
 */
export default function UnsavedBanner({ count }: { count: number }) {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const shown = useRef(false);

  // Start of the sign-up funnel: counted once per page.
  useEffect(() => {
    if (shown.current) return;
    shown.current = true;
    track('unsaved_banner_shown', { bottles: count });
  }, [count]);

  // Closing or leaving the tab would lose the list, so the browser asks first.
  // (Desktop browsers show their own "Leave site?" box; phones mostly don't.)
  useEffect(() => {
    if (sent) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // older browsers need this to show the box
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sent]);

  const bottles = `${count} bottle${count === 1 ? '' : 's'}`;

  return (
    <div className="-mb-4 flex flex-col gap-3 rounded-md border border-warn/40 px-3 py-3 text-sm" data-testid="unsaved-banner">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-warn">
          Not saved yet: your {bottles} {count === 1 ? 'is' : 'are'} only here until you close this tab. Sign in (free,
          no password) to save {count === 1 ? 'it' : 'them'}.
        </p>
        {!asking && (
          <button
            type="button"
            onClick={() => {
              setAsking(true);
              track('sign_in_opened', { from: 'unsaved_banner' });
            }}
            className="shrink-0 rounded-full bg-brass px-3 py-1 text-sm font-medium text-ink"
            data-testid="unsaved-sign-in"
          >
            Sign in to save
          </button>
        )}
      </div>
      {asking && (
        <SignInForm
          from="unsaved_banner"
          testIdPrefix="unsaved"
          autoFocus
          intro={<>Your email, and we&apos;ll send a link that saves your {bottles}.</>}
          sentNote="Keep this tab open: your bottles move into your account when you open the link."
          onSent={() => setSent(true)}
        />
      )}
    </div>
  );
}
