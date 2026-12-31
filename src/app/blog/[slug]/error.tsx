'use client';

import Link from 'next/link';

/** HeyCatch is down and nobody has opened this article yet, so there's no saved copy to show. */
export default function ArticleError() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <h1 className="font-serif text-4xl text-cream">This article isn&apos;t loading right now</h1>
      <p className="text-muted">Try again in a few minutes.</p>
      <Link href="/blog" className="self-start text-brass underline">
        See all articles
      </Link>
    </main>
  );
}
