import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPostDate } from '@/content/blog';
import { AUTHOR, AUTHOR_ID, authorPerson } from '@/lib/author';
import { ORGANIZATION_ID, jsonLd } from '@/lib/organization';
import { blogEntries } from '@/lib/server/blog';

const TITLE = 'Bar pour cost, pricing and inventory guides · Shakewise';
const DESCRIPTION = 'Plain guides to pour cost, drink pricing and bar inventory for owners and bar managers, with the math worked out.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/blog' },
  openGraph: { type: 'website', siteName: 'Shakewise', url: '/blog', title: TITLE, description: DESCRIPTION, images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

export default async function BlogPage() {
  const entries = await blogEntries();
  const blog = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': 'https://www.shakewise.app/blog#blog',
    name: 'The Shakewise blog',
    description: DESCRIPTION,
    url: 'https://www.shakewise.app/blog',
    publisher: { '@id': ORGANIZATION_ID },
    author: authorPerson(),
    blogPost: entries.map((p) => ({
      '@type': 'BlogPosting',
      headline: p.title,
      url: `https://www.shakewise.app/blog/${encodeURIComponent(p.slug)}`,
      datePublished: p.published,
      dateModified: p.updated,
      author: { '@id': AUTHOR_ID },
    })),
  };
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-3">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Blog</h1>
        <p className="text-muted" data-testid="blog-intro">
          The Shakewise blog is a set of plain guides for bar owners and bar managers. Each guide covers pour cost, drink pricing or bar
          inventory. The math is worked out step by step. The example prices are made up, so swap in your own.
        </p>
        <p className="text-sm text-muted">
          Written by{' '}
          <Link href={AUTHOR.path} rel="author" className="text-brass underline">
            {AUTHOR.name}
          </Link>
          , a bartender and the founder of Shakewise.
        </p>
      </header>

      <ul className="flex flex-col divide-y divide-line border-y border-line" data-testid="blog-list">
        {entries.map((p) => (
          <li key={p.slug}>
            <Link href={`/blog/${p.slug}`} className="group flex flex-col gap-2 py-7">
              <h2 className="font-serif text-3xl leading-tight text-cream group-hover:text-brass">{p.title}</h2>
              {p.description && <p className="text-cream/80">{p.description}</p>}
              <p className="text-xs text-muted">
                <time dateTime={p.published}>{formatPostDate(p.published)}</time> · {p.minutes} min read
              </p>
            </Link>
          </li>
        ))}
      </ul>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(blog) }} />
    </main>
  );
}
