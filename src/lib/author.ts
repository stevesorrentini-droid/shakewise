import { ORGANIZATION_ID } from '@/lib/organization';
import { FOUNDER } from '@/lib/proof';

/**
 * Who writes and answers for the blog, everywhere it's shown: the byline, the author page and the
 * schema.org Person the articles point to. Only what Steven has said about himself goes here; his
 * personal profiles come from FOUNDER.links (only links he has confirmed).
 */
export const AUTHOR = {
  name: FOUNDER.name,
  slug: 'steven-sorrentini',
  path: '/author/steven-sorrentini',
  role: 'Founder of Shakewise',
};

export const AUTHOR_URL = `https://www.shakewise.app${AUTHOR.path}`;
export const AUTHOR_ID = `${AUTHOR_URL}#person`;

/** How the articles are made, said plainly on every article and on the author page. */
export const EDITORIAL_NOTE =
  'Shakewise articles are drafted with AI help. Steven Sorrentini, the founder, publishes each one and answers for what it says.';

/** The author as a schema.org Person. */
export function authorPerson() {
  const sameAs = FOUNDER.links.map((l) => l.href);
  return {
    '@type': 'Person',
    '@id': AUTHOR_ID,
    name: AUTHOR.name,
    url: AUTHOR_URL,
    jobTitle: AUTHOR.role,
    worksFor: { '@id': ORGANIZATION_ID },
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

/**
 * A page title that fits 30-60 characters as shown: the brand is added when there's room, and left
 * off (title.absolute) when adding it would run past 60. A title over 60 on its own is kept whole
 * and reported, never cut.
 */
export function pageTitle(title: string): string | { absolute: string } {
  const withBrand = `${title} · Shakewise`;
  if (withBrand.length <= 60) return withBrand;
  if (title.length > 60) console.warn(`Title over 60 characters, shorten it at the source: "${title}" (${title.length})`);
  return { absolute: title };
}
