import type { MetadataRoute } from 'next';

/** The pages Google should index, at the one address they live on (shakewise.app redirects here). */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: 'https://www.shakewise.app/', changeFrequency: 'weekly', priority: 1 },
    { url: 'https://www.shakewise.app/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { url: 'https://www.shakewise.app/terms', changeFrequency: 'yearly', priority: 0.3 },
  ];
}
