'use client';

import { useEffect } from 'react';
import { track } from '@/lib/analytics';
import { DISMISSED_KEY } from '@/lib/arrival';

/** Asks the calculator to open Inventory at the voice count (see Calculator). */
export const OPEN_VOICE_EVENT = 'shakewise:open-voice';

function leave() {
  document.documentElement.setAttribute('data-arrival', 'seen');
  try {
    sessionStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Storage blocked: it shows again on the next visit, which is fine.
  }
}

/**
 * The first screen for visitors from Instagram: one line and one button, matching the post.
 * Hidden by CSS unless <html data-arrival="instagram"> (set before the first paint).
 */
export default function ArrivalHero() {
  useEffect(() => {
    if (document.documentElement.getAttribute('data-arrival') === 'instagram') track('arrival_hero_shown', { from: 'instagram' });
  }, []);

  return (
    <section className="arrival-hero min-h-[78svh] flex-col items-start justify-center gap-7" data-testid="arrival-hero">
      <span className="text-xs uppercase tracking-[0.3em] text-brass">Shakewise</span>
      <h1 className="max-w-xl font-serif text-6xl leading-[1.02] text-cream sm:text-7xl">Count your bar by voice.</h1>
      <div className="flex flex-col items-start gap-4">
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_try', { from: 'instagram' });
            window.dispatchEvent(new Event(OPEN_VOICE_EVENT));
          }}
          className="rounded-full bg-brass px-8 py-4 text-lg font-medium text-ink"
          data-testid="arrival-try"
        >
          Try it →
        </button>
        <button
          type="button"
          onClick={() => {
            leave();
            track('arrival_hero_skip', { from: 'instagram' });
            window.scrollTo({ top: 0 });
          }}
          className="-my-1 py-1 text-sm text-muted underline-offset-4 hover:text-cream hover:underline"
          data-testid="arrival-skip"
        >
          Or cost a drink
        </button>
      </div>
    </section>
  );
}
