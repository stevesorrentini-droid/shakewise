import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, unstable_rethrow } from 'next/navigation';
import type { ReactNode } from 'react';
import HeyCatchBody from '@/components/HeyCatchBody';
import { formatPostDate, getPost } from '@/content/blog';
import { AUTHOR, EDITORIAL_NOTE, authorPerson, pageTitle } from '@/lib/author';
import { jsonForScript } from '@/lib/heycatch-blog';
import { ORGANIZATION_ID } from '@/lib/organization';
import { blogEntries, heycatchArticle } from '@/lib/server/blog';

/** The articles known at build time. Ones published later are made on their first visit. */
export async function generateStaticParams() {
  return (await blogEntries()).map((p) => ({ slug: p.slug }));
}

interface View {
  title: string;
  description: string;
  published: string;
  updated: string;
  minutes: number;
  url: string;
  structuredData: Record<string, unknown>;
  body: ReactNode;
}

/** One article, from this project or from HeyCatch, in the shape the page shows. */
async function load(params: Promise<{ slug: string }>): Promise<View> {
  const slug = decodeURIComponent((await params).slug);
  const url = `https://www.shakewise.app/blog/${encodeURIComponent(slug)}`;
  const own = getPost(slug);
  const article = own ? null : await heycatchArticle(slug);
  if (!own && !article) notFound();

  const about = own
    ? { title: own.title, description: own.description, published: own.published, updated: own.updated ?? own.published, minutes: own.minutes }
    : {
        title: article!.title,
        description: article!.meta_description,
        published: article!.published,
        updated: article!.updated || article!.published,
        minutes: article!.read_time,
      };
  const theirs = article?.jsonLd;
  // Every article names its author (a Person with an author page) and points to the one Organization,
  // including HeyCatch's, whose markup comes without an author.
  const byline = { author: authorPerson(), publisher: { '@id': ORGANIZATION_ID } };
  return {
    ...about,
    url,
    structuredData:
      theirs && Object.keys(theirs).length > 0
        ? { ...theirs, ...(theirs.url ? {} : { url, mainEntityOfPage: url }), ...byline }
        : {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: about.title,
            description: about.description,
            datePublished: about.published,
            dateModified: about.updated,
            mainEntityOfPage: url,
            image: 'https://www.shakewise.app/opengraph-image.png',
            ...byline,
          },
    body: own ? (
      <div className="flex flex-col gap-4" data-testid="blog-body">
        <own.Body />
      </div>
    ) : (
      <HeyCatchBody article={article!} />
    ),
  };
}

export async function generateMetadata({ params }: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  // If HeyCatch is down, only the page itself reports it: failing in both places can stall the response.
  const post = await load(params).catch((error) => {
    unstable_rethrow(error);
    return null;
  });
  if (!post) return { title: 'Shakewise' };
  return {
    title: pageTitle(post.title),
    authors: [{ name: AUTHOR.name, url: AUTHOR.path }],
    description: post.description,
    alternates: { canonical: post.url },
    openGraph: {
      type: 'article',
      siteName: 'Shakewise',
      url: post.url,
      title: post.title,
      description: post.description,
      publishedTime: post.published,
      modifiedTime: post.updated,
      images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }],
    },
  };
}

export default async function BlogPostPage({ params }: PageProps<'/blog/[slug]'>) {
  const post = await load(params);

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
          <p className="text-sm text-cream/80" data-testid="byline">
            By{' '}
            <Link href={AUTHOR.path} rel="author" className="text-brass underline">
              {AUTHOR.name}
            </Link>
            , founder of Shakewise
          </p>
          <p className="text-xs text-muted">
            <time dateTime={post.published}>{formatPostDate(post.published)}</time>
            {post.updated !== post.published && <> · Updated {formatPostDate(post.updated)}</>} · {post.minutes} min read
          </p>
        </header>
        {post.body}
        <p className="border-t border-line pt-4 text-xs text-muted" data-testid="editorial-note">
          {EDITORIAL_NOTE} Spot a mistake? Email{' '}
          <a href="mailto:stevesorrentini@gmail.com" className="underline">
            stevesorrentini@gmail.com
          </a>
          . <Link href={AUTHOR.path} className="underline">More about {AUTHOR.name}</Link>.
        </p>
      </article>

      <aside className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-6" aria-labelledby="blog-try-heading">
        <h2 id="blog-try-heading" className="font-serif text-3xl text-cream">
          Run it with your own prices
        </h2>
        <p className="text-muted">The Shakewise calculator is free. Type in your bottle price and pour, and see the cost and the price to charge.</p>
        <Link href="/" className="self-start rounded-full bg-brass px-6 py-3 font-medium text-ink" data-testid="blog-try">
          Cost a pour now, free
        </Link>
      </aside>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScript(post.structuredData) }} />
    </main>
  );
}
