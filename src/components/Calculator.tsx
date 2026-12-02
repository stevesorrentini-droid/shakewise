'use client';

import { useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import { CATEGORY_LABELS } from '@/lib/bottle-types';
import type { PriceCategory, PriceItem } from '@/lib/price-list';
import AddBottleDialog from './AddBottleDialog';
import InvoiceScanner from './InvoiceScanner';
import { usePriceList } from './usePriceList';
import { useAuth } from './AuthProvider';
import BeerCalculator from './BeerCalculator';
import CocktailCalculator from './CocktailCalculator';
import MenuCheck from './MenuCheck';
import PourCalculator from './PourCalculator';

const TABS = [
  { key: 'spirits', label: 'Spirits', testId: 'tab-spirits' },
  { key: 'wine', label: 'Wine', testId: 'tab-wine' },
  { key: 'sake', label: 'Sake', testId: 'tab-sake' },
  { key: 'beer', label: 'Beer', testId: 'tab-beer' },
  { key: 'cocktails', label: 'Cocktails', testId: 'tab-cocktails' },
  { key: 'menu', label: 'Menu check-up', short: 'Menu', testId: 'tab-menu' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const TAB_FOR: Record<PriceCategory, TabKey> = { spirit: 'spirits', wine: 'wine', sake: 'sake', beer: 'beer' };
const CATEGORY_FOR: Record<TabKey, PriceCategory> = {
  spirits: 'spirit',
  wine: 'wine',
  sake: 'sake',
  beer: 'beer',
  cocktails: 'spirit',
  menu: 'spirit',
};

const noSubscription = () => () => {};

export default function Calculator() {
  const [tab, setTab] = useState<TabKey>('spirits');
  // false in the server's HTML, true once the page is interactive in the browser.
  // Tests wait for data-hydrated="true" before typing, so keystrokes aren't lost on slow browsers.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const priceList = usePriceList();
  const { openSignIn } = useAuth();
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [justAdded, setJustAdded] = useState<PriceItem | null>(null);

  function openAdd() {
    setAdding(true);
    track('add_bottle_opened', { from_tab: tab });
  }

  function added(item: PriceItem) {
    setAdding(false);
    setJustAdded(item);
    setTab(TAB_FOR[item.category]);
  }

  // A newly added item opens selected in its tab; key= remounts that tab so it starts on the new item.
  const addedHere = (cat: PriceCategory) => (justAdded?.category === cat ? justAdded : undefined);
  const tabKey = (cat: PriceCategory) => `${cat}-${addedHere(cat)?.id ?? 'start'}`;

  return (
    <div className="flex flex-col gap-8" data-hydrated={hydrated ? 'true' : 'false'}>
      <div className="-mb-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            // Reading an invoice costs AI time, so it needs an account. Signed out, this opens sign-in.
            if (!priceList.signedIn) {
              openSignIn();
              track('invoice_scan_sign_in_asked', { from_tab: tab });
              return;
            }
            setScanning(true);
            track('invoice_scan_opened', { from_tab: tab });
          }}
          className="rounded-full border border-brass px-3 py-1 text-sm text-brass hover:bg-brass/10"
          data-testid="invoice-open"
          title={priceList.signedIn ? undefined : 'Sign in (free) to scan invoices'}
        >
          Scan an invoice
        </button>
        <button
          type="button"
          onClick={openAdd}
          className="rounded-full border border-brass px-3 py-1 text-sm text-brass hover:bg-brass/10"
          data-testid="add-bottle-open"
        >
          + Add a bottle
        </button>
      </div>
      {priceList.unsaved && priceList.items.length > 0 && (
        <div
          className="-mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-warn/40 px-3 py-2 text-sm"
          data-testid="unsaved-banner"
        >
          <p className="text-warn">
            Not saved yet: your {priceList.items.length} bottle{priceList.items.length === 1 ? ' is' : 's are'} only
            here until you close this tab. Sign in (free, no password) to save {priceList.items.length === 1 ? 'it' : 'them'}.
          </p>
          <button
            type="button"
            onClick={openSignIn}
            className="shrink-0 rounded-full bg-brass px-3 py-1 text-sm font-medium text-ink"
            data-testid="unsaved-sign-in"
          >
            Sign in to save
          </button>
        </div>
      )}
      <nav className="flex gap-2 overflow-x-auto border-b border-line min-[360px]:gap-4 sm:gap-6" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              setJustAdded(null);
              track('calculator_tab_changed', { tab: t.key === 'cocktails' ? 'cocktail' : t.key });
            }}
            data-testid={t.testId}
            className={
              '-mb-px shrink-0 border-b-2 pb-3 text-sm transition-colors sm:tracking-wide ' +
              (tab === t.key ? 'border-brass text-cream' : 'border-transparent text-muted hover:text-cream')
            }
          >
            {'short' in t ? (
              <>
                <span className="sm:hidden">{t.short}</span>
                <span className="hidden sm:inline">{t.label}</span>
              </>
            ) : (
              t.label
            )}
          </button>
        ))}
      </nav>

      {priceList.notice && (
        <div className="-mt-4 flex items-start justify-between gap-3 rounded-md border border-warn/40 px-3 py-2 text-sm">
          <p className="text-warn" data-testid="price-list-notice">
            {priceList.notice}
          </p>
          <button type="button" onClick={priceList.dismissNotice} className="text-muted hover:text-cream" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {/* key= gives each category its own fresh calculator */}
      {justAdded && (
        <p className="-mt-4 text-sm text-good" data-testid="add-bottle-success">
          Added {justAdded.name} to your {CATEGORY_LABELS[justAdded.category]} list.
        </p>
      )}

      {tab === 'spirits' && <PourCalculator key={tabKey('spirit')} category="spirit" initialSaved={addedHere('spirit')} />}
      {tab === 'wine' && <PourCalculator key={tabKey('wine')} category="wine" initialSaved={addedHere('wine')} />}
      {tab === 'sake' && <PourCalculator key={tabKey('sake')} category="sake" initialSaved={addedHere('sake')} />}
      {tab === 'beer' && <BeerCalculator key={tabKey('beer')} initialSaved={addedHere('beer')} />}
      {tab === 'cocktails' && <CocktailCalculator />}
      {tab === 'menu' && <MenuCheck />}

      {scanning && <InvoiceScanner onClose={() => setScanning(false)} />}
      {adding && <AddBottleDialog initialCategory={CATEGORY_FOR[tab]} onClose={() => setAdding(false)} onSaved={added} />}
    </div>
  );
}
