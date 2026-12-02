'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import { startCheckout } from '@/lib/checkout';
import { cleanSpec, type CocktailSpec, type SavedCocktail } from '@/lib/cocktails';
import { useAuth } from './AuthProvider';
import SignInForm from './SignInForm';
import { usePlanInfo } from './usePlan';
import { billingTurnedOn, proFreeText, upgradeLabel } from '@/lib/billing';
import { inputClass } from './ui';

const SUGGESTIONS: Record<'glass' | 'ice' | 'method', string[]> = {
  glass: ['Rocks', 'Double rocks', 'Coupe', 'Nick & Nora', 'Martini', 'Collins', 'Highball', 'Wine glass', 'Flute', 'Copper mug', 'Tiki mug'],
  ice: ['Large cube', 'Cubed', 'Crushed', 'Pebble', 'Collins spear', 'Up (no ice)'],
  method: ['Stirred', 'Shaken', 'Built', 'Blended', 'Whip shake', 'Dry shake, then shake', 'Thrown', 'Swizzled'],
};

/** How staff build the drink: glass, ice, method, garnish and steps. Free to fill in; printing is Pro. */
export function SpecEditor({ cocktail, onChange }: { cocktail: SavedCocktail; onChange: (spec: CocktailSpec) => void }) {
  const spec = cleanSpec(cocktail.spec);
  const set = (patch: Partial<CocktailSpec>) => onChange({ ...spec, ...patch });
  const pick = (field: 'glass' | 'ice' | 'method', label: string) => (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-muted">{label}</span>
      <input
        className={inputClass}
        list={`spec-${field}-options`}
        value={spec[field]}
        maxLength={60}
        onChange={(e) => set({ [field]: e.target.value })}
        data-testid={`spec-${field}`}
      />
      <datalist id={`spec-${field}-options`}>
        {SUGGESTIONS[field].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </label>
  );
  const houseMade = Boolean(cocktail.batch);
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line p-4" data-testid="cocktail-spec">
      <div>
        <h3 className="font-serif text-xl text-cream">{houseMade ? 'Prep for your staff' : 'Spec for your staff'}</h3>
        <p className="text-sm text-muted">Goes on the printable spec sheet with the amounts above. No costs or prices are printed.</p>
      </div>
      {!houseMade && (
      <div className="grid gap-3 sm:grid-cols-2">
        {pick('glass', 'Glass')}
        {pick('ice', 'Ice')}
        {pick('method', 'Method')}
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted">Garnish</span>
          <input
            className={inputClass}
            value={spec.garnish}
            maxLength={120}
            onChange={(e) => set({ garnish: e.target.value })}
            data-testid="spec-garnish"
          />
        </label>
      </div>
      )}
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-muted">Steps (one per line)</span>
        <textarea
          className={inputClass + ' min-h-24'}
          value={spec.steps}
          maxLength={1500}
          placeholder={
            houseMade
              ? 'Heat 1 part water, add 2 parts demerara sugar\nStir until dissolved\nCool, bottle, label with the date'
              : 'Add everything to a mixing glass with ice\nStir 30 seconds\nStrain over a large cube'
          }
          onChange={(e) => set({ steps: e.target.value })}
          data-testid="spec-steps"
        />
      </label>
    </section>
  );
}

/**
 * Download spec sheets as a PDF: this cocktail, or all of them. Pro (free during the beta).
 * The file is made in the browser, so it's instant and works with cocktails kept on this device.
 */
export function SpecSheetButtons({ selected, all }: { selected: SavedCocktail; all: SavedCocktail[] }) {
  const { enabled, session } = useAuth();
  const { plan, trial } = usePlanInfo();
  const [busy, setBusy] = useState<'one' | 'all' | 'upgrade' | null>(null);
  const [note, setNote] = useState<{ kind: 'locked' | 'error'; text: string } | null>(null);
  if (!enabled) return null;

  async function download(which: 'one' | 'all') {
    if (!session) {
      track('spec_sheet_locked', { reason: 'signed_out' });
      setNote({ kind: 'locked', text: `Sign in to download spec sheets. They are part of Shakewise Pro, ${proFreeText(billingTurnedOn())}.` });
      return;
    }
    if (plan === 'free') {
      track('spec_sheet_locked', { reason: 'not_pro' });
      setNote({ kind: 'locked', text: 'Printable spec sheets are part of Shakewise Pro.' });
      return;
    }
    if (plan === 'loading') return;
    setBusy(which);
    setNote(null);
    try {
      const sheet = await import('@/lib/spec-sheet');
      const cards = (which === 'one' ? [selected] : all).map(sheet.specCard);
      const { download: save } = await import('@/lib/export-files');
      save(new Blob([sheet.specSheetPdfBytes(cards)], { type: 'application/pdf' }), `${sheet.specFileName(cards)}.pdf`);
      track('spec_sheet_downloaded', { cocktails: cards.length });
    } catch (e) {
      console.error('Spec sheet failed', e);
      setNote({ kind: 'error', text: "The spec sheet couldn't be made. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function upgrade() {
    if (!session) return;
    setBusy('upgrade');
    try {
      await startCheckout(session.access_token, 'spec_sheets');
    } catch (e) {
      setNote({ kind: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
      setBusy(null);
    }
  }

  const button = 'rounded-md border border-brass px-3 py-2 text-sm text-brass hover:bg-brass/10 disabled:opacity-50';
  return (
    <div className="flex flex-col gap-2" data-testid="spec-sheet-buttons">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">
          Spec sheet (PDF)<span className="ml-1.5 text-[10px] uppercase tracking-wider text-brass">Pro</span>
        </span>
        <button type="button" className={button} disabled={busy !== null} onClick={() => void download('one')} data-testid="spec-sheet-one">
          {busy === 'one' ? 'Making…' : 'This cocktail'}
        </button>
        {all.length > 1 && (
          <button type="button" className={button} disabled={busy !== null} onClick={() => void download('all')} data-testid="spec-sheet-all">
            {busy === 'all' ? 'Making…' : `All ${all.length} cocktails`}
          </button>
        )}
      </div>
      {note?.kind === 'locked' && !session && (
        <SignInForm from="spec_sheet" testIdPrefix="spec-sheet-sign-in" autoFocus intro={<>{note.text} No password: we email you a link and a code.</>} />
      )}
      {note && !(note.kind === 'locked' && !session) && (
        <div className="flex flex-wrap items-center gap-2">
          <p className={'text-sm ' + (note.kind === 'error' ? 'text-bad' : 'text-muted')} data-testid="spec-sheet-note">
            {note.text}
          </p>
          {note.kind === 'locked' && session && (
            <button
              type="button"
              onClick={() => void upgrade()}
              disabled={busy !== null}
              className="rounded-md bg-brass px-3 py-1.5 text-sm font-medium text-ink"
              data-testid="spec-sheet-upgrade"
            >
              {busy === 'upgrade' ? 'Opening checkout…' : upgradeLabel(trial)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
