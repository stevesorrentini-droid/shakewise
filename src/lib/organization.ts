import { FOUNDER } from '@/lib/proof';

/**
 * Who is behind Shakewise (schema.org Organization), rendered once in the root layout so every page
 * carries it. Other structured data points here with { '@id': ORGANIZATION_ID } instead of repeating it.
 * Always spelled "Shakewise". sameAs lists only profiles Shakewise actually owns.
 */
export const ORGANIZATION_ID = 'https://www.shakewise.app/#org';

export const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ORGANIZATION_ID,
  name: 'Shakewise',
  url: 'https://www.shakewise.app/',
  logo: 'https://www.shakewise.app/icon-512.png',
  email: FOUNDER.email,
  founder: { '@type': 'Person', name: FOUNDER.name },
  sameAs: ['https://www.instagram.com/shakewise.app/', 'https://x.com/shakewiseapp', 'https://www.linkedin.com/company/shakewise'],
};

/** JSON for a <script type="application/ld+json">, with "<" escaped so no value can close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
