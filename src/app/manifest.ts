import type { MetadataRoute } from 'next';

/** Add to Home Screen: opens full screen with its own icon, like an app (no app store). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Shakewise',
    short_name: 'Shakewise',
    description: 'Free pour cost calculator and bar inventory app.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#121110',
    theme_color: '#121110',
    categories: ['business', 'food', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
