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
import FaqSection from '@/components/Faq';
import HeroCtas, { SignedOutOnly } from '@/components/HeroCtas';
import JobSections from '@/components/JobSections';
import PricingSection from '@/components/PricingSection';
import { FounderBlock, QuoteStrip, UsageLine } from '@/components/Proof';
import { FOUNDER } from '@/lib/proof';

/**
 * Tells Google and AI assistants what Shakewise is (schema.org): the web app with its free price,
 * and who's behind it.
 */
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      '@id': 'https://www.shakewise.app/#app',
      name: 'Shakewise',
      url: 'https://www.shakewise.app/',
      description:
        'Free pour cost calculator and bar inventory app for bars and restaurants: cocktail and batch costing, bar inventory counts by voice, invoice scanning and menu pricing to your target pour cost.',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any (web browser)',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
        {
          '@type': 'Offer',
          name: 'Shakewise Pro',
          price: '29',
          priceCurrency: 'USD',
          priceSpecification: { '@type': 'UnitPriceSpecification', price: '29', priceCurrency: 'USD', unitText: 'month per venue' },
        },
      ],
      publisher: { '@id': 'https://www.shakewise.app/#org' },
    },
    {
      '@type': 'Organization',
      '@id': 'https://www.shakewise.app/#org',
      name: 'Shakewise',
      url: 'https://www.shakewise.app/',
      logo: 'https://www.shakewise.app/apple-icon.png',
      email: FOUNDER.email,
      founder: { '@type': 'Person', name: FOUNDER.name },
      sameAs: ['https://www.instagram.com/shakewise.app/'],
    },
  ],
};

export default function Home() {
  return (
    <AuthProvider>
      <VenueProvider>
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-5 py-10 sm:px-8">
          <ArrivalHero />
          <header id="top" className="arrival-replaced flex scroll-mt-6 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-3">
              <span className="text-xs uppercase tracking-[0.3em] text-brass">Shakewise · free pour cost calculator for bars and restaurants</span>
              <h1 className="font-serif text-5xl leading-[1.05] text-cream sm:text-6xl">What does your pour really cost?</h1>
              <p className="max-w-xl text-muted">
                Cost any pour, see your cost %, and get the price that hits your target. No login needed.
              </p>
              <HeroCtas />
              <SignedOutOnly>
                <UsageLine />
              </SignedOutOnly>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <ContactButton place="top" />
              <AccountBar />
            </div>
          </header>

          <div id="calculator" className="arrival-replaced scroll-mt-6">
            <JoinInvite />
            <VenueGate>
              <PriceListProvider>
                <Calculator />
              </PriceListProvider>
            </VenueGate>
          </div>

          <SignedOutOnly>
            <div className="flex flex-col gap-14 border-t border-line pt-10">
              <JobSections />
              <QuoteStrip />
              <PricingSection />
              <FaqSection />
              <FounderBlock />
            </div>
          </SignedOutOnly>

          <footer className="mt-auto border-t border-line pt-6 text-xs text-muted/70">
            Example prices are for illustration only. Enter your own invoice prices for real numbers.{' '}
            <Link href="/pricing" className="inline-flex min-h-6 items-center underline" data-testid="pricing-link">
              Pricing
            </Link>
            {' · '}
            <Link href="/blog" className="inline-flex min-h-6 items-center underline" data-testid="footer-blog-link">
              Blog
            </Link>
            {' · '}
            <Link href="/about" className="inline-flex min-h-6 items-center underline" data-testid="footer-about-link">
              About
            </Link>
            {' · '}
            <Link href="/vs/backbar" className="inline-flex min-h-6 items-center underline" data-testid="vs-backbar-link">
              Shakewise vs Backbar
            </Link>
            {' · '}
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
