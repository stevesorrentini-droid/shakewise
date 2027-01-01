import { FOUNDER } from '@/lib/proof';

/**
 * Who is behind Shakewise (schema.org Organization), rendered once in the root layout so every page
 * carries it. Other structured data points here with { '@id': ORGANIZATION_ID } instead of repeating it.
 * Always spelled "Shakewise". sameAs lists only profiles Shakewise actually owns.
 */
export const ORGANIZATION_ID = 'https://www.shakewise.app/#org';

/** Shakewise's own profiles: linked in the footer and listed as sameAs, so both always match. */
export const PROFILES = [
  { label: 'Instagram', href: 'https://www.instagram.com/shakewise.app/' },
  { label: 'X', href: 'https://x.com/shakewiseapp' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/company/shakewise' },
];

export const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ORGANIZATION_ID,
  name: 'Shakewise',
  url: 'https://www.shakewise.app/',
  logo: 'https://www.shakewise.app/icon-512.png',
  email: FOUNDER.email,
  // The same Person the blog's author markup describes (lib/author.ts), by @id.
  founder: { '@type': 'Person', '@id': 'https://www.shakewise.app/author/steven-sorrentini#person', name: FOUNDER.name, url: 'https://www.shakewise.app/author/steven-sorrentini' },
  sameAs: PROFILES.map((p) => p.href),
};

/** Shakewise the web app, with its two plans. On the homepage and the pricing page. */
export const SHAKEWISE_APP = {
  '@type': 'WebApplication',
  '@id': 'https://www.shakewise.app/#app',
  name: 'Shakewise',
  url: 'https://www.shakewise.app/',
  description:
    'Free pour cost calculator and bar inventory app for bars and restaurants: cocktail and batch costing, bar inventory counts by voice, invoice scanning and menu pricing to your target pour cost.',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Any (web browser)',
  offers: [
    { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
    {
      '@type': 'Offer',
      name: 'Shakewise Pro',
      price: '29',
      priceCurrency: 'USD',
      priceSpecification: { '@type': 'UnitPriceSpecification', price: '29', priceCurrency: 'USD', unitText: 'month per venue' },
    },
  ],
  publisher: { '@id': ORGANIZATION_ID },
};

/** JSON for a <script type="application/ld+json">, with "<" escaped so no value can close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
