'use client';

import { useState } from 'react';
import { track } from '@/lib/analytics';
import BeerCalculator from './BeerCalculator';
import CocktailCalculator from './CocktailCalculator';
import PourCalculator from './PourCalculator';

const TABS = [
  { key: 'pour', label: 'Spirits, wine & sake', testId: 'tab-pour' },
  { key: 'beer', label: 'Beer', testId: 'tab-beer' },
  { key: 'cocktails', label: 'Cocktails', testId: 'tab-cocktails' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

export default function Calculator() {
  const [tab, setTab] = useState<TabKey>('pour');

  return (
    <div className="flex flex-col gap-8">
      <nav className="flex gap-6 border-b border-line" role="tablist">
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
              '-mb-px border-b-2 pb-3 text-sm tracking-wide transition-colors ' +
              (tab === t.key ? 'border-brass text-cream' : 'border-transparent text-muted hover:text-cream')
            }
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'pour' && <PourCalculator />}
      {tab === 'beer' && <BeerCalculator />}
      {tab === 'cocktails' && <CocktailCalculator />}
    </div>
  );
}
