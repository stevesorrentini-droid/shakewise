'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import type { MenuLine } from '@/lib/menu-check';
import { reportInput } from '@/lib/menu-report';
import { savePendingReport, sendMenuReport } from '@/lib/pending-report';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';

/**
 * "Email me this report". Signed in: sent to your address now. Signed out: asks for an email,
 * sends the sign-in link, and the report follows once the link is opened.
 */
export default function MenuReportButton({ lines }: { lines: MenuLine[] }) {
  const { enabled, session } = useAuth();
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'sent' | 'error'; text?: string }>({ kind: 'idle' });

  if (!enabled || lines.length === 0) return null;

  async function sendNow(token: string) {
    setState({ kind: 'sending' });
    track('menu_report_requested', { signed_in: true, lines: lines.length });
    try {
      const to = await sendMenuReport(token, reportInput(lines));
      track('menu_report_sent', { lines: lines.length, queued: false });
      setState({ kind: 'sent', text: `Sent to ${to}. Check your inbox, or Spam if it's not there.` });
    } catch (e) {
      setState({ kind: 'error', text: e instanceof Error ? e.message : "The report couldn't be sent." });
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="menu-report">
      {!asking && (
        <button
          type="button"
          disabled={state.kind === 'sending'}
          onClick={() => {
            if (session) void sendNow(session.access_token);
            else {
              setAsking(true);
              track('sign_in_opened', { from: 'menu_report' });
            }
          }}
          className="w-fit rounded-full border border-brass px-4 py-1.5 text-sm text-brass hover:bg-brass/10 disabled:opacity-60"
          data-testid="menu-report-open"
        >
          {state.kind === 'sending' ? 'Sending…' : 'Email me this report'}
        </button>
      )}
      {asking && !session && (
        <SignInForm
          from="menu_report"
          testIdPrefix="report"
          autoFocus
          intro={<>Where should we send it? You&apos;ll get a sign-in link first; open it and the report follows.</>}
          sentNote="Your report is sent as soon as you sign in."
          onSent={() => {
            savePendingReport(reportInput(lines));
            track('menu_report_requested', { signed_in: false, lines: lines.length });
          }}
        />
      )}
      {(state.kind === 'sent' || state.kind === 'error') && (
        <p className={'text-sm ' + (state.kind === 'sent' ? 'text-good' : 'text-bad')} data-testid="menu-report-status" role="status">
          {state.text}
        </p>
      )}
    </div>
  );
}
