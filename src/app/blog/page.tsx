import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPostDate } from '@/content/blog';
import { blogEntries } from '@/lib/server/blog';

const DESCRIPTION = 'Plain guides to pour cost, drink pricing and bar inventory for owners and bar managers, with the math worked out.';

export const metadata: Metadata = {
  title: 'Blog: pour cost, pricing and bar inventory guides · Shakewise',
  description: DESCRIPTION,
  alternates: { canonical: '/blog' },
  openGraph: { type: 'website', siteName: 'Shakewise', url: '/blog', title: 'Blog · Shakewise', description: DESCRIPTION, images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

export default async function BlogPage() {
  const entries = await blogEntries();
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-3">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Blog</h1>
        <p className="text-muted">Plain guides to pour cost, pricing and inventory, with the math worked out.</p>
      </header>

      <ul className="flex flex-col divide-y divide-line border-y border-line" data-testid="blog-list">
        {entries.map((p) => (
          <li key={p.slug}>
            <Link href={`/blog/${p.slug}`} className="group flex flex-col gap-2 py-7">
              <h2 className="font-serif text-3xl leading-tight text-cream group-hover:text-brass">{p.title}</h2>
              <p className="text-xs text-muted">
                <time dateTime={p.published}>{formatPostDate(p.published)}</time> · {p.minutes} min read
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
