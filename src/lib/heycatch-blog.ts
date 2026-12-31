import sanitizeHtml from 'sanitize-html';

/**
 * Reading articles from HeyCatch (heycatch.ai/blog-agents.md): the API calls, and turning an
 * article's HTML into something safe to show. No caching here; that's lib/server/blog.ts.
 */

export interface HeyCatchListItem {
  slug: string;
  title: string;
  meta_description: string;
  /** YYYY-MM-DD. */
  published: string;
  updated: string;
  read_time: number;
  language: string;
}

export interface HeyCatchArticle extends HeyCatchListItem {
  content_html: string;
  jsonLd?: Record<string, unknown> | null;
}

export interface HeyCatchConfig {
  key: string;
  base: string;
}

/** From the environment. No key: null, and the blog shows only the articles kept in this project. */
export function heycatchConfig(): HeyCatchConfig | null {
  const key = process.env.HEYCATCH_API_KEY?.trim();
  if (!key) return null;
  return { key, base: process.env.HEYCATCH_API_BASE?.trim() || 'https://api.heycatch.ai/v1' };
}

const PAGE = 50;
const TIMEOUT_MS = 8000;
/** The longest we'll wait when HeyCatch asks us to slow down. */
const MAX_WAIT_S = 5;

type Fetch = typeof fetch;

/** One GET. Waits and tries once more on 429. Errors never carry the address, which holds the key. */
async function get(config: HeyCatchConfig, path: string, params: Record<string, string>, fetcher: Fetch): Promise<Response> {
  const query = new URLSearchParams({ key: config.key, ...params });
  const once = async () => {
    try {
      return await fetcher(`${config.base}${path}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error(`HeyCatch didn't answer (${path})`);
    }
  };
  const res = await once();
  if (res.status !== 429) return res;
  const wait = Number(res.headers.get('retry-after')) || 1;
  if (wait > MAX_WAIT_S) return res;
  await new Promise((done) => setTimeout(done, wait * 1000));
  return once();
}

/** Every published article, newest first, however many pages that takes. A refused key reads as none. */
export async function fetchArticleList(config: HeyCatchConfig, fetcher: Fetch = fetch): Promise<HeyCatchListItem[]> {
  const all: HeyCatchListItem[] = [];
  for (;;) {
    const res = await get(config, '/articles', { limit: String(PAGE), offset: String(all.length) }, fetcher);
    if (res.status === 401 || res.status === 403) {
      console.error(`HeyCatch refused the blog key (${res.status}). Check HEYCATCH_API_KEY.`);
      return [];
    }
    if (!res.ok) throw new Error(`HeyCatch article list: ${res.status}`);
    const { articles, total } = (await res.json()) as { articles: HeyCatchListItem[]; total: number };
    all.push(...articles);
    if (articles.length === 0 || all.length >= total) return all;
  }
}

/** One article, or null when there's no such article (or the key is refused). */
export async function fetchArticle(config: HeyCatchConfig, slug: string, fetcher: Fetch = fetch): Promise<HeyCatchArticle | null> {
  const res = await get(config, `/articles/${encodeURIComponent(slug)}`, {}, fetcher);
  if ([401, 403, 404].includes(res.status)) return null;
  if (!res.ok) throw new Error(`HeyCatch article: ${res.status}`);
  return ((await res.json()) as { article: HeyCatchArticle }).article;
}

/** Only the tags an article needs. No scripts, styles, frames, event handlers or javascript: links. */
export function cleanArticleHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'a', 'blockquote', 'strong', 'b', 'em', 'i', 'code', 'pre', 'br', 'hr'],
    allowedAttributes: { h2: ['id'], a: ['href', 'title'], th: ['colspan', 'rowspan', 'scope'], td: ['colspan', 'rowspan'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
  });
}

export interface TocEntry {
  id: string;
  /** The heading's words, still HTML-escaped (they come from cleaned HTML, with the tags taken out). */
  html: string;
}

/** The headings to list: every h2 with an id but the FAQ. Key takeaways has no id, so it's never here. */
export function tableOfContents(cleanHtml: string): TocEntry[] {
  return [...cleanHtml.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .filter(([, id]) => id !== 'faq')
    .map(([, id, inner]) => ({ id, html: inner.replace(/<[^>]+>/g, '').trim() }));
}

/** Splits the article after its Key takeaways list, where the table of contents goes. */
export function splitAfterTakeaways(cleanHtml: string): [takeaways: string, rest: string] {
  const start = /<h2>\s*Key takeaways\s*<\/h2>\s*<(ul|ol)>/i.exec(cleanHtml);
  if (!start) return ['', cleanHtml];
  const tags = /<(\/?)(?:ul|ol)>/g;
  tags.lastIndex = start.index + start[0].length;
  let depth = 1;
  for (let tag = tags.exec(cleanHtml); tag; tag = tags.exec(cleanHtml)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return [cleanHtml.slice(0, tags.lastIndex), cleanHtml.slice(tags.lastIndex)];
  }
  return ['', cleanHtml];
}

/** JSON for a script tag: "<" is escaped so nothing in it can close the tag. */
export function jsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

const RTL = ['ar', 'he', 'fa', 'ur'];

/** lang (and dir) for an article that isn't in English, the site's language. */
export function languageProps(language: string): { lang?: string; dir?: 'rtl' } {
  const code = language?.toLowerCase().split('-')[0];
  if (!code || code === 'en') return {};
  return { lang: language, ...(RTL.includes(code) ? { dir: 'rtl' as const } : {}) };
}
