import { cacheLife } from 'next/cache';
import { POSTS } from '@/content/blog';
import { fetchArticle, fetchArticleList, heycatchConfig, type HeyCatchArticle, type HeyCatchListItem } from '@/lib/heycatch-blog';

/**
 * The blog's articles: the ones kept in this project (content/blog) and the ones published in
 * HeyCatch, which show up on their own within about five minutes. If HeyCatch is down, a page that
 * was already made keeps its last good copy: the failed refresh throws, and Next.js keeps the old one.
 */

const LIFE = { stale: 60, revalidate: 300 };
/** After a failed ask: try again soon. */
const RETRY_LIFE = { stale: 30, revalidate: 30 };

/** Failures come out of the cache as a value: a page can stall when a cached function throws. */
type Answer<T> = { ok: true; value: T } | { ok: false };

async function askForList(): Promise<Answer<HeyCatchListItem[]>> {
  'use cache';
  const config = heycatchConfig();
  try {
    const value = config ? await fetchArticleList(config) : [];
    cacheLife(LIFE);
    return { ok: true, value };
  } catch (error) {
    console.error(error);
    cacheLife(RETRY_LIFE);
    return { ok: false };
  }
}

async function askForArticle(slug: string): Promise<Answer<HeyCatchArticle | null>> {
  'use cache';
  const config = heycatchConfig();
  try {
    const value = config ? await fetchArticle(config, slug) : null;
    cacheLife(LIFE);
    return { ok: true, value };
  } catch (error) {
    console.error(error);
    cacheLife(RETRY_LIFE);
    return { ok: false };
  }
}

async function heycatchList(): Promise<HeyCatchListItem[]> {
  const answer = await askForList();
  if (answer.ok) return answer.value;
  // During a build there's no older copy to keep, and an outage must not stop a release.
  if (process.env.NEXT_PHASE === 'phase-production-build') return [];
  throw new Error('HeyCatch is unreachable: keeping the last copy of the article list.');
}

export async function heycatchArticle(slug: string): Promise<HeyCatchArticle | null> {
  const answer = await askForArticle(slug);
  if (answer.ok) return answer.value;
  throw new Error('HeyCatch is unreachable: keeping the last copy of this article.');
}

export interface BlogEntry {
  slug: string;
  title: string;
  /** The one-line summary (its meta description). */
  description: string;
  published: string;
  updated: string;
  minutes: number;
}

/** Every article, newest first. If both places use one address, the one in this project wins. */
export async function blogEntries(): Promise<BlogEntry[]> {
  const own = POSTS.map((p) => ({ slug: p.slug, title: p.title, description: p.description, published: p.published, updated: p.updated ?? p.published, minutes: p.minutes }));
  const taken = new Set(own.map((p) => p.slug));
  const theirs = (await heycatchList())
    .filter((a) => !taken.has(a.slug))
    .map((a) => ({ slug: a.slug, title: a.title, description: a.meta_description, published: a.published, updated: a.updated || a.published, minutes: a.read_time }));
  return [...own, ...theirs].sort((a, b) => b.published.localeCompare(a.published));
}
