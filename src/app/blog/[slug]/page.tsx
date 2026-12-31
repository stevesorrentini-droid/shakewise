import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatPostDate, getPost, POSTS } from '@/content/blog';

export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const url = `/blog/${post.slug}`;
  return {
    title: `${post.title} · Shakewise`,
    description: post.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      siteName: 'Shakewise',
      url,
      title: post.title,
      description: post.description,
      publishedTime: post.published,
      modifiedTime: post.updated ?? post.published,
      images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }],
    },
  };
}

export default async function BlogPostPage({ params }: PageProps<'/blog/[slug]'>) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const { Body } = post;
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.published,
    dateModified: post.updated ?? post.published,
    mainEntityOfPage: `https://www.shakewise.app/blog/${post.slug}`,
    image: 'https://www.shakewise.app/opengraph-image.png',
    author: { '@type': 'Organization', name: 'Shakewise', url: 'https://www.shakewise.app/' },
    publisher: { '@type': 'Organization', name: 'Shakewise', logo: 'https://www.shakewise.app/apple-icon.png' },
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <article className="flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <nav aria-label="Breadcrumb" className="flex gap-2 text-xs uppercase tracking-[0.3em] text-brass">
            <Link href="/" className="inline-flex min-h-6 items-center">
              Shakewise
            </Link>
            <span aria-hidden className="inline-flex items-center">
              /
            </span>
            <Link href="/blog" className="inline-flex min-h-6 items-center">
              Blog
            </Link>
          </nav>
          <h1 className="font-serif text-4xl leading-[1.1] text-cream sm:text-5xl">{post.title}</h1>
          <p className="text-xs text-muted">
            <time dateTime={post.published}>{formatPostDate(post.published)}</time>
            {post.updated && <> · Updated {formatPostDate(post.updated)}</>} · {post.minutes} min read
          </p>
        </header>
        <div className="flex flex-col gap-4" data-testid="blog-body">
          <Body />
        </div>
      </article>

      <aside className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-6" aria-labelledby="try-it">
        <h2 id="try-it" className="font-serif text-3xl text-cream">
          Run it with your own prices
        </h2>
        <p className="text-muted">The Shakewise calculator is free. Type in your bottle price and pour, and see the cost and the price to charge.</p>
        <Link href="/" className="self-start rounded-full bg-brass px-6 py-3 font-medium text-ink" data-testid="blog-try">
          Cost a pour now, free
        </Link>
      </aside>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    </main>
  );
}
