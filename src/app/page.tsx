import Link from 'next/link';
import AccountBar from '@/components/AccountBar';
import ArrivalHero from '@/components/ArrivalHero';
import { AuthProvider } from '@/components/AuthProvider';
import Calculator from '@/components/Calculator';
import ContactButton from '@/components/ContactButton';
import InstallButton from '@/components/InstallButton';
import FeedbackButton from '@/components/FeedbackButton';
import HelpAgent from '@/components/HelpAgent';
import JoinInvite from '@/components/JoinInvite';
import { PriceListProvider } from '@/components/usePriceList';
import VenueGate from '@/components/VenueGate';
import { VenueProvider } from '@/components/VenueProvider';

/** Tells Google what Shakewise is: a free web app for bars (schema.org, for search results). */
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'Shakewise',
  url: 'https://www.shakewise.app/',
  description:
    'Free pour cost calculator and bar inventory app: cocktail and batch costing, bar inventory counts by voice, invoice scanning and menu pricing to your target pour cost.',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Any (web browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
};

export default function Home() {
  return (
    <AuthProvider>
      <VenueProvider>
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-5 py-10 sm:px-8">
          <ArrivalHero />
          <header className="arrival-replaced flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-[0.3em] text-brass">Free beverage calculator</span>
              <h1 className="font-serif text-5xl text-cream sm:text-6xl">Shakewise</h1>
              <p className="max-w-xl text-muted">
                Cost any pour, see your cost %, and get the price that hits your target. No login needed.
              </p>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <ContactButton place="top" />
              <AccountBar />
            </div>
          </header>

          <div className="arrival-replaced">
            <JoinInvite />
            <VenueGate>
              <PriceListProvider>
                <Calculator />
              </PriceListProvider>
            </VenueGate>
          </div>

          <footer className="mt-auto border-t border-line pt-6 text-xs text-muted/70">
            Example prices are for illustration only. Enter your own invoice prices for real numbers.{' '}
            <Link href="/privacy" className="inline-flex min-h-6 items-center underline" data-testid="privacy-link">
              Privacy
            </Link>
            {' · '}
            <Link href="/terms" className="inline-flex min-h-6 items-center underline" data-testid="terms-link">
              Terms
            </Link>
            {' · '}
            <ContactButton place="bottom" />
            {' · '}
            <FeedbackButton />
            {' · '}
            <InstallButton app="Shakewise" />
            <p className="mt-3 max-w-3xl leading-relaxed" data-testid="about-shakewise">
              Shakewise is a free pour cost calculator and bar inventory app for bars and restaurants: cocktail and batch costing, liquor,
              wine and beer cost %, bar inventory counts by voice, invoice scanning, par levels and order lists, and menu pricing to your
              target pour cost. For the kitchen, its sister app{' '}
              <a href="https://www.searwise.app" className="inline-flex min-h-6 items-center underline hover:text-cream" data-testid="searwise-link">
                Searwise
              </a>{' '}
              is a free food cost and plate cost calculator.
            </p>
          </footer>
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
        </main>
        <HelpAgent />
      </VenueProvider>
    </AuthProvider>
  );
}
