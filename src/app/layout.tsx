import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Geist } from 'next/font/google';
import './globals.css';
import { ORGANIZATION, jsonLd } from '@/lib/organization';
import { ARRIVAL_SCRIPT } from '@/lib/arrival';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const cormorant = Cormorant_Garamond({
  variable: '--font-cormorant',
  subsets: ['latin'],
  weight: ['500', '600'],
});

export const metadata: Metadata = {
  // shakewise.app and shakewise.vercel.app serve the same pages: tell Google the www address is the one to index.
  metadataBase: new URL('https://www.shakewise.app'),
  alternates: { canonical: '/' },
  title: 'Shakewise · Free pour cost calculator and bar inventory app',
  description:
    'Free pour cost calculator for bars: cost spirits, wine, sake, beer and cocktails, count bar inventory by voice, scan invoices and price your menu to your target pour cost %.',
  keywords: ['pour cost calculator', 'bar inventory app', 'cocktail costing', 'liquor cost calculator', 'beverage cost', 'bar inventory', 'pour cost'],
  applicationName: 'Shakewise',
  // On the home screen (iPhone): opens full screen, with its own name under the icon.
  appleWebApp: { capable: true, title: 'Shakewise', statusBarStyle: 'black-translucent' },
  // The preview card wherever the link is shared (LinkedIn, iMessage, Instagram DMs); the picture is opengraph-image.png.
  openGraph: {
    type: 'website',
    siteName: 'Shakewise',
    url: '/',
    title: 'Shakewise · Free pour cost calculator and bar inventory app',
    description: 'Cost any pour, see your pour cost %, count your bar by voice, and get the price that hits your target.',
  },
  // Google Search Console's ownership check: the code from its "HTML tag" option, set as an environment variable in Vercel.
  ...(process.env.GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION } } : {}),
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#121110',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // suppressHydrationWarning: the arrival script below may add data-arrival before the app loads.
    <html lang="en" className={`${geistSans.variable} ${cormorant.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Before the first paint: visitors from Instagram open on the voice-count screen (lib/arrival.ts). */}
        <script dangerouslySetInnerHTML={{ __html: ARRIVAL_SCRIPT }} />
        {/* Who is behind the site (schema.org Organization), on every page. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ORGANIZATION) }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
