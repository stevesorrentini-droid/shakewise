'use client';

import { useEffect, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { useAuth } from './AuthProvider';

/** What was open when feedback was sent: the selected tab, else the page. */
function currentContext(): string {
  const tab = document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim();
  return (tab || window.location.pathname).slice(0, 120);
}

/**
 * The Feedback button at the bottom of the page: a short note, saved and emailed to Steven.
 * Signed out, it asks (optionally) where to reply.
 */
export default function FeedbackButton() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const signedIn = Boolean(session);

  async function send() {
    setBusy(true);
    setError(null);
    const context = currentContext();
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ message, email: signedIn ? undefined : email, context, website }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't send that just now. Try again in a minute.");
      track('feedback_sent', { context, signed_in: signedIn });
      setDone(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send that just now. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setDone(false);
          setError(null);
        }}
        className="inline-flex min-h-6 items-center underline"
        data-testid="feedback-open"
      >
        Feedback
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={() => setOpen(false)} data-testid="feedback-backdrop">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-line bg-panel p-5 text-sm text-cream"
            data-testid="feedback-dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="feedback-title" className="font-serif text-2xl">
                Feedback
              </h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-muted hover:text-cream">
                ×
              </button>
            </div>
            {done ? (
              <>
                <p className="text-good" role="status" data-testid="feedback-thanks">
                  Thanks! It went straight to Steven, who built Shakewise. {signedIn || email ? "He'll reply if there's a question." : ''}
                </p>
                <button type="button" onClick={() => setOpen(false)} className="self-start rounded-md bg-brass px-4 py-1.5 font-medium text-ink">
                  Done
                </button>
              </>
            ) : (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <p className="text-muted">What&apos;s missing, confusing or broken? Anything you&apos;d add? It goes straight to the person who built Shakewise.</p>
                <label className="sr-only" htmlFor="feedback-message">
                  Your feedback
                </label>
                <textarea
                  id="feedback-message"
                  ref={box}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={2000}
                  rows={5}
                  className="rounded-md border border-line bg-ink p-3 text-cream"
                  data-testid="feedback-message"
                />
                {!signedIn && (
                  <label className="flex flex-col gap-1 text-muted">
                    Your email, if you&apos;d like a reply (optional)
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-md border border-line bg-ink px-3 py-2 text-cream" data-testid="feedback-email" />
                  </label>
                )}
                {/* People never see or fill this in; bots do. */}
                <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" aria-hidden="true" name="website" />
                {error && (
                  <p className="text-bad" role="alert" data-testid="feedback-error">
                    {error}
                  </p>
                )}
                <button type="submit" disabled={busy || message.trim().length < 3} className="self-start rounded-md bg-brass px-4 py-1.5 font-medium text-ink disabled:opacity-50" data-testid="feedback-send">
                  {busy ? 'Sending…' : 'Send'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
