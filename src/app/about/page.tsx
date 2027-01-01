import type { Metadata } from 'next';
import Link from 'next/link';
import { FounderBlock } from '@/components/Proof';
import { PRO_PRICE_LABEL } from '@/lib/billing';
import { authorPerson } from '@/lib/author';
import { ORGANIZATION_ID, jsonLd } from '@/lib/organization';
import { FOUNDER } from '@/lib/proof';

/** The page itself (schema.org): about Shakewise, run by Steven. */
const PAGE_DATA = {
  '@context': 'https://schema.org',
  '@type': 'AboutPage',
  url: 'https://www.shakewise.app/about',
  name: 'About Shakewise',
  about: { '@id': ORGANIZATION_ID },
  author: authorPerson(),
};

export const metadata: Metadata = {
  title: { absolute: 'About Shakewise: the bartender behind the app' },
  description: `Who runs Shakewise and why: ${FOUNDER.name}, a bartender who built a free pour cost calculator and bar inventory app for bars and restaurants.`,
  alternates: { canonical: '/about' },
  openGraph: { type: 'website', siteName: 'Shakewise', url: '/about', title: 'About Shakewise: the bartender behind the app', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Who's behind Shakewise, in plain words. Keep it true: only what Steven has said about himself. */
export default function AboutPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise
        </Link>
        <h1 className="font-serif text-5xl text-cream">About Shakewise</h1>
      </header>

      <FounderBlock withAboutLink={false} />

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl text-cream">Why it exists</h2>
        <p>
          Most bars don&apos;t know their real pour cost until the month is over, and by then the money is gone. The numbers live in
          spreadsheets that go wrong the moment a distributor changes a price, and inventory gets counted on paper and added up by hand.
        </p>
        <p>
          Shakewise does that math for you: what every pour, cocktail and batch costs, the price that keeps you at your target cost %,
          and, with Pro, a count of the back bar by voice and a look at what was poured against what sold.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-2xl text-cream">How it&apos;s run</h2>
        <p>
          Shakewise is run by {FOUNDER.name}, a sole proprietor in Florida, doing business as Shakewise. The calculator is free.
          Shakewise Pro is {PRO_PRICE_LABEL}; see <Link href="/pricing" className="text-brass underline">Pricing</Link>. It&apos;s built for
          single-venue bars and restaurants.
        </p>
        <p>
          For the kitchen, its sister app{' '}
          <a href="https://www.searwise.app" className="text-brass underline">
            Searwise
          </a>{' '}
          does the same for food: plate and recipe costing to a target food cost %.
        </p>
        <p>
          Questions, ideas or a bug? Email <a href={`mailto:${FOUNDER.email}`} className="text-brass underline">{FOUNDER.email}</a>. It goes straight
          to Steven.
        </p>
      </section>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
    </main>
  );
}
