import type { Metadata, Viewport } from 'next';
import { Cormorant_Garamond, Geist } from 'next/font/google';
import './globals.css';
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
  title: 'Shakewise · Beverage costing for every pour',
  description:
    'Free bar costing calculator for spirits, wine, sake, beer and cocktails. See your pour cost % and the price that hits your target.',
  // The preview card wherever the link is shared (LinkedIn, iMessage, Instagram DMs); the picture is opengraph-image.png.
  openGraph: {
    type: 'website',
    siteName: 'Shakewise',
    url: '/',
    title: 'Shakewise · Beverage costing for every pour',
    description: 'Free bar costing calculator. Cost any pour, see your cost %, and get the price that hits your target.',
  },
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
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
