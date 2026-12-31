import { test, expect } from '@playwright/test';
import {
  cleanArticleHtml,
  fetchArticle,
  fetchArticleList,
  jsonForScript,
  languageProps,
  splitAfterTakeaways,
  tableOfContents,
} from '../../src/lib/heycatch-blog';

const config = { key: 'test-key', base: 'https://heycatch.test/v1' };

/** A fetch that answers from a list of replies, and remembers what was asked. */
function fakeFetch(...replies: { status?: number; body?: unknown; headers?: Record<string, string> }[]) {
  const asked: { url: URL; headers: unknown }[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    asked.push({ url: new URL(url), headers: init?.headers });
    const r = replies[Math.min(asked.length, replies.length) - 1];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: r.headers });
  }) as typeof fetch;
  return { fetcher, asked };
}

const items = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ slug: `a-${from + i}` }));

test.describe('Asking HeyCatch', () => {
  test('reads every page of the list, with the key in the address and no extra headers', async () => {
    const { fetcher, asked } = fakeFetch({ body: { articles: items(50), total: 63 } }, { body: { articles: items(13, 50), total: 63 } });
    expect(await fetchArticleList(config, fetcher)).toHaveLength(63);
    expect(asked.map((a) => a.url.searchParams.get('offset'))).toEqual(['0', '50']);
    expect(asked[0].url.searchParams.get('key')).toBe('test-key');
    expect(asked[0].headers).toBeUndefined();
  });

  test('an empty page ends the list, whatever the total says', async () => {
    const { fetcher } = fakeFetch({ body: { articles: [], total: 5 } });
    expect(await fetchArticleList(config, fetcher)).toEqual([]);
  });

  test('a refused key is no articles; an outage is an error, without the key in it', async () => {
    expect(await fetchArticleList(config, fakeFetch({ status: 403 }).fetcher)).toEqual([]);
    await expect(fetchArticleList(config, fakeFetch({ status: 500 }).fetcher)).rejects.toThrow('500');
    const down = (async () => {
      throw new Error('failed: https://heycatch.test/v1/articles?key=test-key');
    }) as typeof fetch;
    const error = await fetchArticleList(config, down).catch((e: Error) => e);
    expect(String(error)).toContain("didn't answer");
    expect(String(error)).not.toContain('test-key');
  });

  test('told to slow down: waits, then asks once more and no more', async () => {
    const { fetcher, asked } = fakeFetch({ status: 429, headers: { 'retry-after': '1' } });
    await expect(fetchArticleList(config, fetcher)).rejects.toThrow('429');
    expect(asked).toHaveLength(2);
  });

  test('one article by its address; none is null', async () => {
    const { fetcher, asked } = fakeFetch({ body: { article: { slug: 'a b' } } });
    expect(await fetchArticle(config, 'a b', fetcher)).toEqual({ slug: 'a b' });
    expect(asked[0].url.pathname).toBe('/v1/articles/a%20b');
    expect(await fetchArticle(config, 'x', fakeFetch({ status: 404 }).fetcher)).toBeNull();
  });
});

test.describe('An article made safe', () => {
  test('scripts, handlers, frames, styles and javascript: links go; the writing and h2 ids stay', () => {
    const clean = cleanArticleHtml(
      '<h2 id="one" onclick="x()">One</h2><script>bad()</script><style>p{}</style><iframe src="https://x.test"></iframe><p style="color:red">Hi <a href="javascript:bad()">there</a> <a href="https://ok.test">ok</a></p><img src=x onerror=bad()>',
    );
    expect(clean).toBe('<h2 id="one">One</h2><p>Hi <a>there</a> <a href="https://ok.test">ok</a></p>');
  });

  test('structured data cannot close its script tag', () => {
    expect(jsonForScript({ t: '</script>' })).toBe('{"t":"\\u003c/script>"}');
  });
});

test.describe('Table of contents', () => {
  const html =
    '<h2>Key takeaways</h2><ul><li>A<ul><li>B</li></ul></li></ul><p>Intro</p><h2 id="cost">Cost &amp; <em>price</em></h2><p>x</p><h2 id="faq">FAQ</h2>';

  test('lists the headings with an id, but not the FAQ', () => {
    expect(tableOfContents(html)).toEqual([{ id: 'cost', html: 'Cost &amp; price' }]);
  });

  test('goes right after the whole takeaways list, or first when there is none', () => {
    const [takeaways, rest] = splitAfterTakeaways(html);
    expect(takeaways).toBe('<h2>Key takeaways</h2><ul><li>A<ul><li>B</li></ul></li></ul>');
    expect(rest.startsWith('<p>Intro</p>')).toBe(true);
    expect(splitAfterTakeaways('<p>Just text</p>')).toEqual(['', '<p>Just text</p>']);
  });
});

test('an article in another language says so; right-to-left ones read that way', () => {
  expect(languageProps('en')).toEqual({});
  expect(languageProps('de')).toEqual({ lang: 'de' });
  expect(languageProps('ar')).toEqual({ lang: 'ar', dir: 'rtl' });
});
