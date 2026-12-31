'use client';

import { useEffect, useState } from 'react';
import { track } from '@/lib/analytics';
import { getSupabase } from '@/lib/supabase';
import { loadToastConnection, toastHeaders, toastLocationLabel, type ToastConnection } from '@/lib/toast-connection';
import type { Venue } from '@/lib/venues';
import { useAuth } from './AuthProvider';

const input = 'rounded-md border border-line bg-raised px-3 py-2 text-sm text-cream focus:border-brass focus:outline-none';
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/**
 * Connect Toast, in a venue's settings on The Pass: the owner or a Manager pastes the venue's
 * read-only Toast API credentials (Toast Web > Integrations > Toast API access), Shakewise checks
 * them with Toast, and from then on a count's sales can be pulled from Toast instead of exported.
 * Staff see whether it's connected.
 */
export default function ToastConnect({ venue }: { venue: Venue }) {
  const { session } = useAuth();
  const canManage = venue.role !== 'staff';
  const [conn, setConn] = useState<ToastConnection | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ apiHost: 'https://ws-api.toasttab.com', clientId: '', clientSecret: '', restaurantGuid: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Bumped after connecting or disconnecting, to read the connection again.
  const [version, setVersion] = useState(0);
  const load = async () => setVersion((v) => v + 1);

  useEffect(() => {
    const db = getSupabase();
    let live = true;
    const read = db ? loadToastConnection(db, venue.id) : Promise.resolve(null);
    void read.then((c) => live && setConn(c));
    return () => {
      live = false;
    };
  }, [venue.id, version]);

  async function connect() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/toast', { method: 'POST', headers: toastHeaders(session.access_token, venue.id), body: JSON.stringify(form) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        track('toast_connect_failed', { status: res.status });
        throw new Error(body.error ?? "Couldn't connect Toast. Try again.");
      }
      track('toast_connected', { replaced: Boolean(conn) });
      setForm((f) => ({ ...f, clientSecret: '' }));
      setOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof TypeError ? 'No connection. Try again.' : err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/toast', { method: 'DELETE', headers: toastHeaders(session.access_token, venue.id) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't disconnect Toast. Try again.");
      track('toast_disconnected', {});
      setConfirming(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (conn === undefined) return null;
  if (!conn && !canManage) return null;

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3 text-sm" data-testid="toast-connect">
      <p className="text-cream">Toast</p>
      {conn ? (
        <>
          <p className="text-muted" data-testid="toast-status">
            Connected to <span className="text-cream">{toastLocationLabel(conn)}</span> since {day(conn.connectedAt)}.{' '}
            {conn.lastPullAt ? `Sales last pulled ${day(conn.lastPullAt)}.` : 'No sales pulled yet.'} Pull a count&apos;s sales from Toast in Inventory.
          </p>
          {conn.lastError && (
            <p className="text-xs text-warn" data-testid="toast-last-error">
              Last try: {conn.lastError}
            </p>
          )}
        </>
      ) : (
        <p className="text-muted">
          On Toast? Connect it and pull each count&apos;s drinks sold straight from Toast, instead of exporting a sales report. Read-only: Shakewise
          can&apos;t change anything in Toast.
        </p>
      )}

      {canManage && !open && (
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setOpen(true)} className="w-fit rounded-md border border-brass px-3 py-2 text-brass hover:bg-brass/10" data-testid="toast-open">
            {conn ? 'Replace credentials' : 'Connect Toast'}
          </button>
          {conn &&
            (confirming ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Disconnect Toast and delete the saved credentials?</span>
                <button type="button" disabled={busy} onClick={() => void disconnect()} className="text-bad hover:underline" data-testid="toast-disconnect-confirm">
                  Disconnect
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="text-muted hover:text-cream">
                  Keep
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="text-muted hover:text-cream" data-testid="toast-disconnect">
                Disconnect
              </button>
            ))}
        </div>
      )}

      {canManage && open && (
        // Not a <form>: this sits inside the venue's settings form, and a nested form would submit that one.
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3" data-testid="toast-form">
          <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
            <li>
              In Toast Web, go to <b className="text-cream">Integrations › Toast API access › Manage credentials</b> and create <b className="text-cream">Standard API</b>{' '}
              credentials. It needs Toast&apos;s API access (part of Restaurant Management Suite Essentials).
            </li>
            <li>
              Give them the <b className="text-cream">orders</b> scope (add <b className="text-cream">restaurants</b> to show the location&apos;s name), and pick this venue&apos;s
              location.
            </li>
            <li>Copy the API access URL, client ID, client secret and the location&apos;s GUID into the boxes below.</li>
          </ol>
          <label className="flex flex-col gap-1 text-xs text-muted">
            API access URL
            <input className={input} value={form.apiHost} onChange={(e) => setForm({ ...form, apiHost: e.target.value })} autoComplete="off" data-testid="toast-host" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Client ID
            <input className={input} value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} autoComplete="off" spellCheck={false} data-testid="toast-client-id" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Client secret
            <input
              className={input}
              type="password"
              value={form.clientSecret}
              onChange={(e) => setForm({ ...form, clientSecret: e.target.value })}
              autoComplete="new-password"
              spellCheck={false}
              data-testid="toast-client-secret"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Location GUID
            <input
              className={input}
              value={form.restaurantGuid}
              onChange={(e) => setForm({ ...form, restaurantGuid: e.target.value })}
              autoComplete="off"
              spellCheck={false}
              placeholder="4622e7a9-b4be-3fef-9220-b3dad273e0b4"
              data-testid="toast-guid"
            />
          </label>
          <p className="text-xs text-muted">
            The secret is checked with Toast, then stored encrypted. Nobody, including the venue&apos;s team, can see it again; replace or disconnect it here.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void connect()}
              disabled={busy || !form.clientId.trim() || !form.clientSecret.trim() || !form.restaurantGuid.trim()}
              className="rounded-md bg-brass px-4 py-2 font-medium text-ink disabled:opacity-50"
              data-testid="toast-save"
            >
              {busy ? 'Checking with Toast…' : 'Connect'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-2 text-muted hover:text-cream">
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="text-bad" role="alert" data-testid="toast-error">
          {error}
        </p>
      )}
    </div>
  );
}
