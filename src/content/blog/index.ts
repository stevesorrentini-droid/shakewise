import type { ComponentType } from 'react';
import HowToCalculatePourCost from './how-to-calculate-pour-cost';
import HowToPriceACocktail from './how-to-price-a-cocktail';

export interface Post {
  /** The address: /blog/<slug>. Don't change it once an article is live. */
  slug: string;
  title: string;
  /** One or two sentences for Google and link previews (160 characters at most). */
  description: string;
  /** YYYY-MM-DD. */
  published: string;
  /** YYYY-MM-DD, only after a real change to the article. */
  updated?: string;
  minutes: number;
  Body: ComponentType;
}

/**
 * The articles kept in this project; HeyCatch's come from its API (lib/server/blog.ts). To add one: write its body as a component in this folder, then add it
 * here. The list, its page, the sitemap and the search markup all read from this. Work out any
 * numbers with lib/costing, so an article never disagrees with the calculator.
 */
const ALL: Post[] = [
  {
    slug: 'how-to-calculate-pour-cost',
    title: 'How to calculate pour cost, step by step',
    description: 'The pour cost formula in plain words, worked through for one spirit pour and one margarita, plus the mistakes that throw the number off.',
    published: '2026-12-30',
    updated: '2027-01-01',
    minutes: 6,
    Body: HowToCalculatePourCost,
  },
  {
    slug: 'how-to-price-a-cocktail',
    title: 'How to price a cocktail to hit a 20% pour cost',
    description: 'Turn what a cocktail costs you into a menu price that hits your target pour cost, and know what to do when that price looks wrong for your room.',
    published: '2026-12-30',
    updated: '2027-01-01',
    minutes: 5,
    Body: HowToPriceACocktail,
  },
];

/** Newest first; same day keeps the order above. */
export const POSTS: Post[] = [...ALL].sort((a, b) => b.published.localeCompare(a.published));

export function getPost(slug: string): Post | undefined {
  return POSTS.find((p) => p.slug === slug);
}

/** "December 30, 2026", the same in every time zone. */
export function formatPostDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
