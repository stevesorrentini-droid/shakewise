'use client';

import { useState, useSyncExternalStore } from 'react';
import { track } from '@/lib/analytics';
import BeerCalculator from './BeerCalculator';
import CocktailCalculator from './CocktailCalculator';
import PourCalculator from './PourCalculator';

const TABS = [
  { key: 'spirits', label: 'Spirits', testId: 'tab-spirits' },
  { key: 'wine', label: 'Wine', testId: 'tab-wine' },
  { key: 'sake', label: 'Sake', testId: 'tab-sake' },
  { key: 'beer', label: 'Beer', testId: 'tab-beer' },
  { key: 'cocktails', label: 'Cocktails', testId: 'tab-cocktails' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const noSubscription = () => () => {};

export default function Calculator() {
  const [tab, setTab] = useState<TabKey>('spirits');
  // false in the server's HTML, true once the page is interactive in the browser.
  // Tests wait for data-hydrated="true" before typing, so keystrokes aren't lost on slow browsers.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);

  return (
    <div className="flex flex-col gap-8" data-hydrated={hydrated ? 'true' : 'false'}>
      <nav className="flex gap-6 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              setTab(t.key);
              track('calculator_tab_changed', { tab: t.key === 'cocktails' ? 'cocktail' : t.key });
            }}
            data-testid={t.testId}
            className={
              '-mb-px shrink-0 border-b-2 pb-3 text-sm tracking-wide transition-colors ' +
              (tab === t.key ? 'border-brass text-cream' : 'border-transparent text-muted hover:text-cream')
            }
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* key= gives each category its own fresh calculator */}
      {tab === 'spirits' && <PourCalculator key="spirit" category="spirit" />}
      {tab === 'wine' && <PourCalculator key="wine" category="wine" />}
      {tab === 'sake' && <PourCalculator key="sake" category="sake" />}
      {tab === 'beer' && <BeerCalculator />}
      {tab === 'cocktails' && <CocktailCalculator />}
    </div>
  );
}
