'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { OPEN_VOICE_EVENT } from './ArrivalHero';
import { OPEN_BATCH_EVENT, OPEN_COCKTAIL_EVENT, OPEN_ITEM_EVENT, OPEN_PLACE_EVENT, OPEN_TOOL_EVENT, type Tool } from '@/lib/tool-events';
import { takeReturnTo } from '@/lib/return-to';
import { track } from '@/lib/analytics';
import { CATEGORY_LABELS } from '@/lib/bottle-types';
import type { PriceCategory, PriceItem } from '@/lib/price-list';
import AddBottleDialog from './AddBottleDialog';
import InvoiceScanner from './InvoiceScanner';
import { usePriceList } from './usePriceList';
import UnsavedBanner from './UnsavedBanner';
import InventoryView from './InventoryView';
import TodayCard from './TodayCard';
import SearchBox from './SearchBox';
import HandoffCard from './HandoffCard';
import PendingReportSender from './PendingReportSender';
import BeerCalculator from './BeerCalculator';
import CocktailCalculator from './CocktailCalculator';
import BatchesView from './BatchesView';
import MenuCheck from './MenuCheck';
import PourCalculator from './PourCalculator';
import { usePlan } from './usePlan';
import { useCanEdit, useVenue } from './VenueProvider';
import { getSupabase } from '@/lib/supabase';
import { touchVenue } from '@/lib/venues';

const TABS = [
  { key: 'spirits', label: 'Spirits', testId: 'tab-spirits' },
  { key: 'wine', label: 'Wine', testId: 'tab-wine' },
  { key: 'sake', label: 'Sake', testId: 'tab-sake' },
  { key: 'beer', label: 'Beer', testId: 'tab-beer' },
  { key: 'cocktails', label: 'Cocktails', testId: 'tab-cocktails' },
  { key: 'batches', label: 'Batches', testId: 'tab-batches' },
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
  batches: 'spirit',
  menu: 'spirit',
};

const noSubscription = () => () => {};

export default function Calculator() {
  // Signed in, a venue opens where you left it (this is remade for each venue).
  const venue = useVenue().venue;
  // Staff: everything to look at and inventory to count; the tools that change prices are hidden.
  const canEdit = useCanEdit();
  const [tab, setTab] = useState<TabKey>(() => TABS.find((t) => t.key === venue?.last_view)?.key ?? 'spirits');
  // Costing (the calculators) or Inventory (a Pro feature).
  const [view, setView] = useState<'costing' | 'inventory'>(() => (venue?.last_view === 'inventory' ? 'inventory' : 'costing'));

  // What you move to is what you're working on: remembered for the venue's glance on The Pass.
  // Opening a venue isn't working on something, so where it opens isn't sent.
  const workingOn = view === 'inventory' ? 'inventory' : tab;
  const sent = useRef<string | null>(null);
  const venueId = venue?.id ?? null;
  useEffect(() => {
    if (!venueId) return;
    if (sent.current === null || sent.current === workingOn) {
      sent.current = workingOn;
      return;
    }
    sent.current = workingOn;
    const db = getSupabase();
    if (db) void touchVenue(db, venueId, workingOn).catch(() => {});
  }, [venueId, workingOn]);
  // Bumped by "Upload sales report": Inventory opens the latest count at its sales card.
  const [salesRequest, setSalesRequest] = useState(0);
  // "Batch" on a cocktail: the Batches tab opens at that plan (key= starts it there).
  const [batchPlan, setBatchPlan] = useState<string | undefined>(undefined);
  useEffect(() => {
    function open(e: Event) {
      setBatchPlan((e as CustomEvent<string>).detail);
      setView('costing');
      setTab('batches');
    }
    window.addEventListener(OPEN_BATCH_EVENT, open);
    return () => window.removeEventListener(OPEN_BATCH_EVENT, open);
  }, []);

  // A Today line: the Inventory view, or a Costing tab.
  useEffect(() => {
    const open = (e: Event) => {
      const place = (e as CustomEvent<string>).detail;
      if (place === 'inventory') setView('inventory');
      else if (TABS.some((t) => t.key === place)) {
        setView('costing');
        setTab(place as TabKey);
      }
      requestAnimationFrame(() => document.querySelector('[aria-label="Costing or inventory"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    window.addEventListener(OPEN_PLACE_EVENT, open);
    return () => window.removeEventListener(OPEN_PLACE_EVENT, open);
  }, []);

  // "Try it →" on the Instagram first screen: open Inventory and bring the voice count into view.
  useEffect(() => {
    function openVoice() {
      setView('inventory');
      let tries = 0;
      const find = () => {
        const target = document.querySelector('[data-testid="voice-count"]') ?? document.querySelector('[data-testid="inventory-view"]');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else if (++tries < 40) window.setTimeout(find, 50);
      };
      window.setTimeout(find, 50);
    }
    window.addEventListener(OPEN_VOICE_EVENT, openVoice);
    return () => window.removeEventListener(OPEN_VOICE_EVENT, openVoice);
  }, []);
  // false in the server's HTML, true once the page is interactive in the browser.
  // Tests wait for data-hydrated="true" before typing, so keystrokes aren't lost on slow browsers.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const priceList = usePriceList();


  // Back from signing in that started in Inventory (Google, Apple or the email link open a fresh
  // page, which starts on Costing): open Inventory again, where they were about to count.
  useEffect(() => {
    if (!priceList.signedIn) return;
    const t = window.setTimeout(() => {
      if (takeReturnTo() === 'inventory') setView('inventory');
    }, 0);
    return () => window.clearTimeout(t);
  }, [priceList.signedIn]);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const plan = usePlan();
  const [justAdded, setJustAdded] = useState<PriceItem | null>(null);

  // Search: a bottle opens selected on its tab; a cocktail on Cocktails.
  const [opened, setOpened] = useState<PriceItem | null>(null);
  const [cocktailOpen, setCocktailOpen] = useState<string | undefined>(undefined);
  const itemsRef = useRef(priceList.items);
  useEffect(() => {
    itemsRef.current = priceList.items;
  }, [priceList.items]);
  useEffect(() => {
    const onItem = (e: Event) => {
      const item = itemsRef.current.find((i) => i.id === (e as CustomEvent<string>).detail);
      if (!item) return;
      setJustAdded(null);
      setOpened(item);
      setView('costing');
      setTab(TAB_FOR[item.category]);
    };
    const onCocktail = (e: Event) => {
      setCocktailOpen((e as CustomEvent<string>).detail);
      setView('costing');
      setTab('cocktails');
    };
    window.addEventListener(OPEN_ITEM_EVENT, onItem);
    window.addEventListener(OPEN_COCKTAIL_EVENT, onCocktail);
    return () => {
      window.removeEventListener(OPEN_ITEM_EVENT, onItem);
      window.removeEventListener(OPEN_COCKTAIL_EVENT, onCocktail);
    };
  }, []);

  // The tools can also be opened from elsewhere (an empty Inventory offers them).
  useEffect(() => {
    function open(e: Event) {
      const tool = (e as CustomEvent<Tool>).detail;
      if (tool === 'import') setImporting(true);
      else if (tool === 'scan') setScanning(true);
      else if (tool === 'add') setAdding(true);
    }
    window.addEventListener(OPEN_TOOL_EVENT, open);
    return () => window.removeEventListener(OPEN_TOOL_EVENT, open);
  }, []);

  function openAdd() {
    setAdding(true);
    track('add_bottle_opened', { from_tab: tab });
  }

  function added(item: PriceItem) {
    setAdding(false);
    // While counting inventory, a new bottle just joins the count sheet.
    if (view === 'inventory') return;
    setJustAdded(item);
    setTab(TAB_FOR[item.category]);
  }

  // A newly added item opens selected in its tab; key= remounts that tab so it starts on the new item.
  const addedHere = (cat: PriceCategory) => (justAdded?.category === cat ? justAdded : opened?.category === cat ? opened : undefined);
  const tabKey = (cat: PriceCategory) => `${cat}-${addedHere(cat)?.id ?? 'start'}`;

  return (
    <div className="flex flex-col gap-8" data-hydrated={hydrated ? 'true' : 'false'}>
      <HandoffCard />
      <TodayCard />
      <SearchBox />
      <div className="-mb-2 grid grid-cols-2 rounded-full border border-line p-1 sm:w-fit" role="group" aria-label="Costing or inventory">
        {(
          [
            ['costing', 'Costing'],
            ['inventory', 'Inventory'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => {
              setView(key);
              if (key === 'inventory') track('inventory_opened', { plan: priceList.signedIn ? 'signed_in' : 'signed_out' });
            }}
            className={
              'rounded-full px-5 py-1.5 text-sm transition-colors ' + (view === key ? 'bg-brass text-ink' : 'text-muted hover:text-cream')
            }
            data-testid={`view-${key}`}
          >
            {label}
            {key === 'inventory' && ' '}
            {key === 'inventory' && <span className={'ml-0.5 text-[10px] uppercase tracking-wider ' + (view === key ? 'text-ink/70' : 'text-brass')}>Pro</span>}
          </button>
        ))}
      </div>
      {!canEdit && (
        <p className="-mb-4 text-sm text-muted" data-testid="staff-note">
          You&apos;re Staff at {venue?.name}: you can see prices, cocktails and batches, and count inventory. A manager changes prices.
        </p>
      )}
      {canEdit && (
      <div className="-mb-4 flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            // Pro, but shown to everyone. The dialog always opens, so the tap visibly does something:
            // signed out, it explains importing and asks for an email; on the free plan it offers the upgrade.
            if (!priceList.signedIn) {
              track('bottle_import_locked', { reason: 'signed_out' });
              track('sign_in_opened', { from: 'bottle_import' });
            } else if (plan === 'free') track('bottle_import_locked', { reason: 'not_pro' });
            setImporting(true);
            track('bottle_import_opened', { plan: plan ?? 'signed_out' });
          }}
          className="rounded-full border border-brass px-3 py-1 text-sm text-brass hover:bg-brass/10"
          data-testid="import-open"
          title={priceList.signedIn ? undefined : 'Sign in to import your bottle list'}
        >
          Import bottle list
          <span className="ml-1.5 text-[10px] uppercase tracking-wider">Pro</span>
        </button>
        <button
          type="button"
          onClick={() => {
            // Reading an invoice costs AI time, so it needs an account. Signed out, the dialog asks for an email.
            if (!priceList.signedIn) track('sign_in_opened', { from: 'invoice_scan' });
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
          onClick={() => {
            // POS sales go with an inventory count (they explain what was used between two counts).
            track('sales_shortcut_clicked', { from: 'toolbar', signed_in: priceList.signedIn });
            // Signed out, Inventory's demo opens a sales card with the sign-in, scrolled into view.
            if (!priceList.signedIn) track('sign_in_opened', { from: 'sales_report' });
            setView('inventory');
            setSalesRequest((n) => n + 1);
          }}
          className="rounded-full border border-brass px-3 py-1 text-sm text-brass hover:bg-brass/10"
          data-testid="sales-open"
        >
          Upload sales report
          <span className="ml-1.5 text-[10px] uppercase tracking-wider">Pro</span>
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
      )}
      <PendingReportSender />
      {priceList.unsaved && priceList.items.length > 0 && <UnsavedBanner count={priceList.items.length} />}
      {view === 'costing' && (
        // Seven tabs don't fit across a phone: there they sit in two rows (the four pours, then cocktails,
        // batches and Menu check-up), so none hides off screen. Wider screens keep one row.
        <nav className="grid grid-cols-4 gap-x-2 gap-y-1 border-b border-line sm:flex sm:gap-6 sm:overflow-x-auto" role="tablist">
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
      )}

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

      {view === 'inventory' && <InventoryView openSales={salesRequest} />}

      {/* key= gives each category its own fresh calculator */}
      {view === 'costing' && justAdded && (
        <p className="-mt-4 text-sm text-good" data-testid="add-bottle-success">
          Added {justAdded.name} to your {CATEGORY_LABELS[justAdded.category]} list.
        </p>
      )}

      {view === 'costing' && tab === 'spirits' && <PourCalculator key={tabKey('spirit')} category="spirit" initialSaved={addedHere('spirit')} />}
      {view === 'costing' && tab === 'wine' && <PourCalculator key={tabKey('wine')} category="wine" initialSaved={addedHere('wine')} />}
      {view === 'costing' && tab === 'sake' && <PourCalculator key={tabKey('sake')} category="sake" initialSaved={addedHere('sake')} />}
      {view === 'costing' && tab === 'beer' && <BeerCalculator key={tabKey('beer')} initialSaved={addedHere('beer')} />}
      {view === 'costing' && tab === 'cocktails' && <CocktailCalculator key={cocktailOpen ?? 'start'} initialId={cocktailOpen} />}
      {view === 'costing' && tab === 'batches' && <BatchesView key={batchPlan ?? 'start'} openPlan={batchPlan} />}
      {view === 'costing' && tab === 'menu' && <MenuCheck />}

      {scanning && canEdit && <InvoiceScanner onClose={() => setScanning(false)} />}
      {importing && canEdit && <InvoiceScanner mode="import" onClose={() => setImporting(false)} />}
      {adding && canEdit && <AddBottleDialog initialCategory={CATEGORY_FOR[tab]} onClose={() => setAdding(false)} onSaved={added} />}
    </div>
  );
}
