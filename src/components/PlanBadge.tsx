'use client';

import { useEffect, useState } from 'react';
import { useAuth } from './AuthProvider';
import { useVenue } from './VenueProvider';
import { getSupabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import {
  applyBillingPreviewParam,
  BETA_ENDS_SHORT,
  BUNDLE_PRICE_LABEL,
  billingTurnedOn,
  planEndsAt,
  coversShakewise,
  isProStatus,
  planFor,
  PRO_PRICE_LABEL,
  TRIAL_NOTE,
  trialEligible,
  trialEndsAt,
  upgradeLabel,
} from '@/lib/billing';
import { venueHeaders } from '@/lib/venues';
import TermsNote from './TermsNote';
import ProCode from './ProCode';
import { useCodeGrant } from './useCodeGrant';
import { usePlan } from './usePlan';
import { codeDay } from '@/lib/pro-codes';

type Sub = { status: string; cancel_at_period_end: boolean; current_period_end: string | null; cancel_at: string | null; venue_id?: string | null; product?: string | null };
/** key: person and venue. sub: the open venue's. any: whether this person ever had one (the trial is once). */
type Loaded = { key: string; sub: Sub | null; any: boolean; failed?: boolean };
type Note = { tone: 'good' | 'bad' | 'muted'; text: string } | null;

/** Reads ?checkout=success|cancelled once, then tidies the address bar. */
function readCheckoutResult(): 'success' | 'cancelled' | null {
  const value = new URLSearchParams(window.location.search).get('checkout');
  return value === 'success' || value === 'cancelled' ? value : null;
}

const RETURN_NOTES: Record<'success' | 'cancelled' | 'trial', Note> = {
  success: { tone: 'good', text: "You're on Shakewise Pro. Thanks for backing Shakewise!" },
  trial: { tone: 'good', text: "Your free trial has started. Everything in Pro is open. Thanks for trying Shakewise!" },
  cancelled: { tone: 'muted', text: "Checkout cancelled. You weren't charged." },
};

/**
 * The open venue's plan. Shown only after sign-in (so it renders in the browser only).
 * Beta: everything is free. With billing on: Upgrade, or Pro with Manage billing.
 */
export default function PlanBadge() {
  const { session } = useAuth();
  const [billingOn] = useState(() => {
    applyBillingPreviewParam(window.location.search);
    return billingTurnedOn();
  });
  const [checkoutResult] = useState(readCheckoutResult);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [note, setNote] = useState<Note>(() => (checkoutResult ? RETURN_NOTES[checkoutResult] : null));
  const [busy, setBusy] = useState(false);
  // During the beta: the plans, opened from "Start Pro now".
  const [plansOpen, setPlansOpen] = useState(false);
  // True while we wait for Stripe to confirm a payment that just went through.
  const [confirming, setConfirming] = useState(checkoutResult === 'success');

  const userId = session?.user.id ?? null;
  const openVenue = useVenue().venue;
  const venueId = openVenue?.id ?? null;
  // A venue you were invited into: its owner's plan, and its owner's to change.
  const shared = Boolean(openVenue && openVenue.role !== 'owner');
  const sharedPlan = usePlan();
  const code = useCodeGrant();
  const key = userId && venueId ? `${userId}:${venueId}` : null;
  const token = session?.access_token ?? null;

  // Report the return from Stripe once, and remove ?checkout= so a refresh doesn't repeat the message.
  useEffect(() => {
    if (!checkoutResult) return;
    track('checkout_returned', { result: checkoutResult });
    const url = new URL(window.location.href);
    url.searchParams.delete('checkout');
    window.history.replaceState(null, '', url);
  }, [checkoutResult]);

  // Load this account's subscription. Right after paying, Stripe can take a few seconds
  // to tell us, so keep checking briefly until Pro shows up.
  useEffect(() => {
    const db = getSupabase();
    // Loaded during the beta too: anyone can start paying early, and a paid plan shows.
    if (!db || !userId || !key || shared) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = checkoutResult === 'success' ? 8 : 1;

    async function load() {
      // select('*') keeps working while a new column is still being added to the database.
      const { data, error } = await db!.from('subscriptions').select('*').eq('user_id', userId!);
      if (cancelled) return;
      if (error) {
        // Don't guess: someone who already pays must never be shown "Upgrade" because of a hiccup.
        setLoaded({ key: key!, sub: null, any: true, failed: true });
        setConfirming(false);
        return;
      }
      // Pro is per venue: this venue's live subscription, else its latest one.
      const all = (data ?? []) as Sub[];
      // A Searwise-only plan (the kitchen app) isn't Shakewise Pro.
      const mine = all.filter((s) => s.venue_id === venueId && coversShakewise(s));
      const sub = mine.find((s) => isProStatus(s.status)) ?? mine[0] ?? null;
      setLoaded({ key: key!, sub, any: all.length > 0 });
      tries -= 1;
      const isPro = planFor(true, sub?.status) === 'pro';
      if (isPro && checkoutResult === 'success' && sub?.status === 'trialing') setNote(RETURN_NOTES.trial);
      if (!isPro && tries > 0) {
        timer = setTimeout(load, 2000);
      } else {
        setConfirming(false);
        if (!isPro && checkoutResult === 'success') {
          setNote({ tone: 'muted', text: 'Payment received. Pro can take a minute to switch on. Refresh the page shortly.' });
        }
      }
    }
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId, venueId, key, checkoutResult, shared]);

  async function goTo(endpoint: '/api/billing/checkout' | '/api/billing/portal', product?: 'shakewise' | 'bundle') {
    if (!token) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...venueHeaders() },
        body: JSON.stringify(product ? { product } : {}),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !body.url) throw new Error(body.error ?? 'Something went wrong. Try again.');
      window.location.assign(body.url);
    } catch (err) {
      setNote({ tone: 'bad', text: err instanceof Error ? err.message : 'Something went wrong. Try again.' });
      setBusy(false);
    }
  }

  const noteLine = note && (
    <p
      className={'text-sm ' + (note.tone === 'good' ? 'text-good' : note.tone === 'bad' ? 'text-bad' : 'text-muted')}
      data-testid="billing-message"
    >
      {note.text}
    </p>
  );

  // A Pro code's line: when its free days run (they start when the beta ends).
  const codeLine = code.active && code.proUntil && (
    <p className="max-w-xs text-xs text-good sm:text-right" data-testid="pro-code-active">
      Your code gives you Pro free until {codeDay(code.proUntil)}.
    </p>
  );

  const current = loaded && loaded.key === key ? loaded : null;
  // Never had a subscription: the buttons offer the free trial.
  const trial = Boolean(current && trialEligible(current.any ? { status: 'had' } : null, !current.failed));

  /** Shakewise Pro, or both apps on one plan. */
  const buyOptions = (
    <div className="flex flex-col items-start gap-2 sm:items-end" data-testid="upgrade-options">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          track('upgrade_clicked', { trial, product: 'shakewise' });
          goTo('/api/billing/checkout', 'shakewise');
        }}
        className="rounded-md bg-brass px-4 py-1.5 text-sm font-medium text-ink disabled:opacity-60"
        data-testid="upgrade-button"
      >
        {busy ? 'Opening checkout…' : `${upgradeLabel(trial)} · ${trial ? `then ${PRO_PRICE_LABEL}` : PRO_PRICE_LABEL}`}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          track('upgrade_clicked', { trial, product: 'bundle' });
          goTo('/api/billing/checkout', 'bundle');
        }}
        className="rounded-md border border-brass/60 px-4 py-1.5 text-left text-sm text-cream hover:bg-brass/10 disabled:opacity-60 sm:text-right"
        data-testid="upgrade-bundle"
      >
        {`Shakewise + Searwise Pro · ${trial ? `free for 30 days, then ${BUNDLE_PRICE_LABEL}` : BUNDLE_PRICE_LABEL}`}
        <span className="block text-xs text-muted">Shakewise for the bar and Searwise for the kitchen</span>
      </button>
      {trial && (
        <p className="max-w-xs text-xs text-muted sm:text-right" data-testid="trial-note">
          {TRIAL_NOTE}
        </p>
      )}
      <TermsNote className="max-w-xs text-xs text-muted sm:text-right" />
    </div>
  );

  // The beta: Pro is free for everyone until it ends, and anyone can start their plan early.
  // After it, Pro from a code (or a beta pass) works the same way: free until it runs out, with a
  // plan to start any time to keep it after that.
  const paidNow = Boolean(current && !current.failed && planFor(true, current.sub?.status) === 'pro');
  const codeFree = billingOn && code.active && code.proUntil && !shared ? code.proUntil : null;
  if ((!billingOn && (shared || !paidNow)) || (codeFree && !paidNow)) {
    const until = codeFree ? codeDay(codeFree) : BETA_ENDS_SHORT;
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full border border-brass/50 px-3 py-1 text-xs text-brass" data-testid="plan-badge">
            {codeFree ? `Pro · free until ${until}` : `Pro · free during the beta, until ${until}`}
          </span>
          {!shared && current && !current.failed && !confirming && (
            <button
              type="button"
              onClick={() => setPlansOpen((o) => !o)}
              aria-expanded={plansOpen}
              className="min-h-11 text-sm text-brass hover:underline"
              data-testid="start-pro"
            >
              {plansOpen ? 'Hide plans' : 'Start Pro now'}
            </button>
          )}
        </div>
        {plansOpen && !shared && (
          <div className="mt-2 flex flex-col items-start gap-2 sm:items-end" data-testid="start-pro-panel">
            <p className="max-w-xs text-xs text-muted sm:text-right">
              {codeFree ? `Your Pro is free until ${until}.` : `Pro is free for everyone until ${until}.`} Start your plan now to keep it after that.
            </p>
            {buyOptions}
          </div>
        )}
        {!codeFree && codeLine}
        <ProCode hidden={code.active} />
        {noteLine}
      </div>
    );
  }

  if (shared) {
    if (sharedPlan === 'loading' || sharedPlan === null) return noteLine || null;
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <span
          className={'rounded-full px-3 py-1 text-xs ' + (sharedPlan === 'pro' ? 'bg-brass font-medium text-ink' : 'border border-line text-muted')}
          data-testid="plan-badge"
        >
          {sharedPlan === 'pro' ? `Pro · on ${openVenue!.name}'s plan` : 'Free plan'}
        </span>
        {sharedPlan !== 'pro' && (
          <p className="max-w-xs text-xs text-muted sm:text-right" data-testid="shared-plan-note">
            {openVenue!.name}&apos;s owner can upgrade it to Pro for the whole team.
          </p>
        )}
      </div>
    );
  }

  // Pro from a code, with no live subscription on this venue: no billing to manage.
  if (code.active && code.proUntil && !(loaded?.key === key && planFor(true, loaded?.sub?.status) === 'pro')) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <span className="rounded-full bg-brass px-3 py-1 text-xs font-medium text-ink" data-testid="plan-badge">
          Pro · free with your code until {codeDay(code.proUntil)}
        </span>
        <ProCode hidden />
        {noteLine}
      </div>
    );
  }

  if (!current) return noteLine || null;
  if (current.failed) {
    return (
      <p className="text-xs text-muted" data-testid="plan-unavailable">
        Couldn&apos;t check your plan right now. Refresh in a minute.
      </p>
    );
  }
  const plan = planFor(true, current.sub?.status);
  if (plan !== 'pro' && confirming) return noteLine;

  if (plan === 'pro') {
    const endsAt = current.sub ? planEndsAt(current.sub) : null;
    const trialEnd = current.sub && !endsAt ? trialEndsAt(current.sub) : null;
    const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const label = endsAt ? `Pro · ends ${day(endsAt)}` : trialEnd ? `Pro · free trial until ${day(trialEnd)}` : current.sub?.status === 'trialing' ? 'Pro · free trial' : 'Pro';
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-brass px-3 py-1 text-xs font-medium text-ink" data-testid="plan-badge">
            {label}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              track('billing_portal_opened', {});
              goTo('/api/billing/portal');
            }}
            className="text-sm text-brass hover:underline disabled:opacity-60"
            data-testid="manage-billing"
          >
            {busy ? 'Opening…' : 'Manage billing'}
          </button>
        </div>
        {noteLine}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      {buyOptions}
      <ProCode />
      {noteLine}
    </div>
  );
}
