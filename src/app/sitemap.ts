import type { MetadataRoute } from 'next';
import { POSTS } from '@/content/blog';

/** The pages Google should index, at the one address they live on (shakewise.app redirects here). */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: 'https://www.shakewise.app/', changeFrequency: 'weekly', priority: 1 },
    { url: 'https://www.shakewise.app/pricing', changeFrequency: 'monthly', priority: 0.8 },
    { url: 'https://www.shakewise.app/vs/backbar', changeFrequency: 'monthly', priority: 0.6 },
    { url: 'https://www.shakewise.app/blog', changeFrequency: 'weekly', priority: 0.7 },
    ...POSTS.map((p) => ({ url: `https://www.shakewise.app/blog/${p.slug}`, lastModified: p.updated ?? p.published, priority: 0.7 })),
    { url: 'https://www.shakewise.app/about', changeFrequency: 'monthly', priority: 0.5 },
    { url: 'https://www.shakewise.app/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { url: 'https://www.shakewise.app/terms', changeFrequency: 'yearly', priority: 0.3 },
  ];
}
