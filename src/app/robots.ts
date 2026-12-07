import type { MetadataRoute } from 'next';

/** Crawl the pages, not the API or the analytics relay; and here is the sitemap. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/ingest/'] },
    sitemap: 'https://www.shakewise.app/sitemap.xml',
    host: 'https://www.shakewise.app',
  };
}
