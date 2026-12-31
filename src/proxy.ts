import { NextResponse, type NextRequest } from 'next/server';
import { getPost } from '@/content/blog';
import { fetchArticleList, heycatchConfig } from '@/lib/heycatch-blog';

/**
 * A real 404 for an article that doesn't exist. The page itself can't send one: by the time it knows,
 * the response has already started as a 200. If HeyCatch can't be asked, the page decides.
 */

const FRESH_MS = 60_000;
let known: { slugs: Set<string>; at: number } | null = null;

async function exists(slug: string): Promise<boolean> {
  if (getPost(slug)) return true;
  const config = heycatchConfig();
  if (!config) return false;
  if (known?.slugs.has(slug)) return true;
  if (!known || Date.now() - known.at > FRESH_MS) {
    known = { slugs: new Set((await fetchArticleList(config)).map((a) => a.slug)), at: Date.now() };
  }
  return known.slugs.has(slug);
}

export async function proxy(request: NextRequest) {
  let slug: string;
  try {
    slug = decodeURIComponent(request.nextUrl.pathname.split('/')[2] ?? '');
    if (await exists(slug)) return NextResponse.next();
  } catch {
    return NextResponse.next();
  }
  // No page lives here, so the site's own 404 page answers.
  return NextResponse.rewrite(new URL('/blog/not/found', request.url));
}

export const config = { matcher: '/blog/:slug' };
