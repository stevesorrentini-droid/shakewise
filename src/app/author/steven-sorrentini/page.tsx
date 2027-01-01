import type { Metadata } from 'next';
import Link from 'next/link';
import { FounderBlock } from '@/components/Proof';
import { formatPostDate } from '@/content/blog';
import { AUTHOR, AUTHOR_URL, EDITORIAL_NOTE, authorPerson } from '@/lib/author';
import { jsonLd } from '@/lib/organization';
import { FOUNDER } from '@/lib/proof';
import { blogEntries } from '@/lib/server/blog';

const DESCRIPTION = `${AUTHOR.name} is a bartender and the founder of Shakewise. His guides to pour cost, drink pricing and bar inventory, and how they're written.`;

export const metadata: Metadata = {
  title: { absolute: `${AUTHOR.name}, founder of Shakewise` },
  description: DESCRIPTION,
  alternates: { canonical: AUTHOR.path },
  openGraph: { type: 'profile', siteName: 'Shakewise', url: AUTHOR.path, title: `${AUTHOR.name}, founder of Shakewise`, description: DESCRIPTION },
};

/**
 * The author page every article links to: who Steven is, what he has written, how the articles are
 * made. Only what he has said about himself: add experience here in his own words, never guessed.
 */
export default async function AuthorPage() {
  const entries = await blogEntries();
  const profile = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: AUTHOR_URL,
    name: `${AUTHOR.name}, founder of Shakewise`,
    mainEntity: authorPerson(),
  };
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/blog" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise blog
        </Link>
        <h1 className="font-serif text-5xl text-cream">{AUTHOR.name}</h1>
        <p className="text-muted">{AUTHOR.role}</p>
      </header>

      <FounderBlock />

      <section className="flex flex-col gap-3" aria-labelledby="author-who">
        <h2 id="author-who" className="font-serif text-2xl text-cream">
          Who is {AUTHOR.name}?
        </h2>
        <p>
          {AUTHOR.name} is a bartender and the founder of Shakewise, a free pour cost calculator and bar inventory app. He built
          Shakewise because he was costing pours and batch cocktails by hand in spreadsheets. Every invoice change made those numbers
          wrong.
        </p>
        <p>
          He runs Shakewise as a sole proprietor in Florida. He also built{' '}
          <a href="https://www.searwise.app" className="text-brass underline">
            Searwise
          </a>
          , the kitchen version, for plate and recipe costing. You can read more on the{' '}
          <Link href="/about" className="text-brass underline">
            About page
          </Link>
          .
        </p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="author-pieces">
        <h2 id="author-pieces" className="font-serif text-2xl text-cream">
          What has he written?
        </h2>
        <ul className="flex flex-col divide-y divide-line border-y border-line" data-testid="author-articles">
          {entries.map((p) => (
            <li key={p.slug} className="py-4">
              <Link href={`/blog/${p.slug}`} className="text-lg text-cream underline hover:text-brass">
                {p.title}
              </Link>
              <p className="text-xs text-muted">
                <time dateTime={p.published}>{formatPostDate(p.published)}</time> · {p.minutes} min read
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="author-how">
        <h2 id="author-how" className="font-serif text-2xl text-cream">
          How are the articles written?
        </h2>
        <p data-testid="author-editorial-note">{EDITORIAL_NOTE}</p>
        <p>
          The example numbers in Shakewise&apos;s own articles are worked out with the same math as the calculator, so an article never
          disagrees with the app. Spot a mistake? Email{' '}
          <a href={`mailto:${FOUNDER.email}`} className="text-brass underline">
            {FOUNDER.email}
          </a>{' '}
          and it gets fixed.
        </p>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(profile) }} />
    </main>
  );
}
