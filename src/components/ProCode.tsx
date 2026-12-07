'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { CODE_APPLIED_EVENT, codeDay, normalizeCode, readPendingCode, setPendingCode, subscribePendingCode } from '@/lib/pro-codes';
import { useAuth } from './AuthProvider';

type Result = { tone: 'good' | 'bad'; text: string } | null;

/** Sends a code for the signed-in account. Says what happened in plain words. */
async function redeem(token: string, raw: string, from: 'typed' | 'link'): Promise<Result> {
  const code = normalizeCode(raw);
  if (!code) return { tone: 'bad', text: "That code isn't valid. Check it and try again." };
  try {
    const res = await fetch('/api/pro-code', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const body = (await res.json().catch(() => ({}))) as { proUntil?: string | null; error?: string };
    if (!res.ok) {
      // A used-up or wrong code won't work later either: don't keep it waiting.
      if (res.status === 400 || res.status === 404 || res.status === 409) setPendingCode(null);
      return { tone: 'bad', text: body.error ?? "Couldn't add the code just now. Try again in a minute." };
    }
    setPendingCode(null);
    track('pro_code_applied', { from });
    window.dispatchEvent(new Event(CODE_APPLIED_EVENT));
    return { tone: 'good', text: body.proUntil ? `Code added. Shakewise Pro is free for you until ${codeDay(body.proUntil)}, no card needed.` : 'Code added.' };
  } catch {
    return { tone: 'bad', text: "Couldn't add the code just now. Try again in a minute." };
  }
}

/**
 * "Have a code?" for the signed-in account, plus the code from an invite link (?code=…), which is
 * applied by itself as soon as the person is signed in.
 */
export default function ProCode({ hidden = false }: { hidden?: boolean }) {
  const { session } = useAuth();
  const token = session?.access_token ?? null;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const tried = useRef<string | null>(null);
  const pending = useSyncExternalStore(subscribePendingCode, readPendingCode, () => null);

  // A code from an invite link: use it once, right after sign-in.
  useEffect(() => {
    if (!token || !pending || tried.current === pending) return;
    tried.current = pending;
    // No cancelling: using the code clears it, which runs this again, and the answer must still show.
    void redeem(token, pending, 'link').then(setResult);
  }, [token, pending]);

  if (!token) return null;
  const message = result && (
    <p className={'max-w-xs text-xs sm:text-right ' + (result.tone === 'good' ? 'text-good' : 'text-bad')} role="status" data-testid="pro-code-result">
      {result.text}
    </p>
  );
  // Pro from a code is already shown by the plan badge: only a problem is worth saying here.
  if (hidden) return result?.tone === 'bad' ? message : null;
  if (result?.tone === 'good') return message;

  if (!open) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <button type="button" onClick={() => setOpen(true)} className="-my-1 py-1 text-xs text-muted underline hover:text-cream" data-testid="pro-code-open">
          Have a code?
        </button>
        {message}
      </div>
    );
  }

  return (
    <form
      className="flex flex-col items-start gap-1 sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setResult(await redeem(token, value, 'typed'));
        setBusy(false);
      }}
      data-testid="pro-code-form"
    >
      <div className="flex items-center gap-2">
        <label className="sr-only" htmlFor="pro-code-input">
          Pro code
        </label>
        <input
          id="pro-code-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Your code"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="w-36 rounded-md border border-line bg-ink px-2 py-1 text-sm uppercase text-cream placeholder:normal-case placeholder:text-muted/70"
          data-testid="pro-code-input"
        />
        <button type="submit" disabled={busy || !value.trim()} className="rounded-md border border-brass px-3 py-1 text-sm text-brass disabled:opacity-50" data-testid="pro-code-apply">
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>
      {message}
    </form>
  );
}
