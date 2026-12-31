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
  founder: { '@type': 'Person', name: FOUNDER.name },
  sameAs: PROFILES.map((p) => p.href),
};

/** JSON for a <script type="application/ld+json">, with "<" escaped so no value can close the tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
