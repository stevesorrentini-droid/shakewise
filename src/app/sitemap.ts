import type { MetadataRoute } from 'next';
import { blogEntries } from '@/lib/server/blog';

/** The pages Google should index, at the one address they live on (shakewise.app redirects here). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await blogEntries();
  return [
    { url: 'https://www.shakewise.app/', changeFrequency: 'weekly', priority: 1 },
    { url: 'https://www.shakewise.app/pricing', changeFrequency: 'monthly', priority: 0.8 },
    { url: 'https://www.shakewise.app/vs/backbar', changeFrequency: 'monthly', priority: 0.6 },
    { url: 'https://www.shakewise.app/blog', changeFrequency: 'weekly', priority: 0.7 },
    ...articles.map((a) => ({ url: `https://www.shakewise.app/blog/${encodeURIComponent(a.slug)}`, lastModified: a.updated, priority: 0.7 })),
    { url: 'https://www.shakewise.app/about', changeFrequency: 'monthly', priority: 0.5 },
    { url: 'https://www.shakewise.app/author/steven-sorrentini', changeFrequency: 'monthly', priority: 0.4 },
    { url: 'https://www.shakewise.app/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { url: 'https://www.shakewise.app/terms', changeFrequency: 'yearly', priority: 0.3 },
  ];
}
