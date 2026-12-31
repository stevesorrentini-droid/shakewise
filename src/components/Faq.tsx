import { PRO_PRICE_LABEL, PRO_TRIAL_DAYS } from '@/lib/billing';

/** Plain answers to what bar owners ask before they try a tool. Keep them true to the app and the Terms. */
export const FAQS: { q: string; a: string }[] = [
  {
    q: 'Is Shakewise free?',
    a: 'Yes. The pour cost calculator, cocktail and batch costing, and pricing to a target cost % are free, with or without an account. Shakewise Pro adds inventory counts, sales reports, bottle-list imports, price alerts, exports and spec sheets.',
  },
  {
    q: 'How much is Shakewise Pro?',
    a: `${PRO_PRICE_LABEL}, billed monthly with no contract and no setup fee. It starts with a ${PRO_TRIAL_DAYS}-day free trial: a card is needed to start it, and you can cancel anytime before the trial ends and pay nothing.`,
  },
  {
    q: 'Do I need an account to cost a pour?',
    a: 'No. Type the bottle price, the bottle size and the pour, and Shakewise shows the pour cost and the price to charge to hit your target cost %. A free account saves your price list so it is there on every shift and every phone.',
  },
  {
    q: 'How does counting inventory by voice work?',
    a: "Tap Start counting and say the bottle and how much is left, like \"Tito's, three and a half. Campari two.\" Shakewise matches each bottle to your list and fills in full bottles and tenths. You can also type the count or print a blank count sheet.",
  },
  {
    q: 'Can it read my invoices?',
    a: 'Yes. Upload a PDF or a photo of a distributor invoice and Shakewise reads each line, matches it to your bottles and updates your costs. Check the numbers it read before you save.',
  },
  {
    q: 'Does it connect to my POS?',
    a: "Toast, yes. With Pro, an owner or manager connects it once (your Toast plan needs API access), and you pull each count's sales straight from Toast. On Square or any other POS, export the item sales (product mix) report as Excel, CSV, PDF or a photo, and upload it. Either way, Shakewise matches each item to your drinks and shows what was poured against what sold.",
  },
  {
    q: 'Who is Shakewise for?',
    a: "Single-venue bars and restaurants: owners, bar managers and beverage directors who want their pour cost under control and their back bar counted fast. If you run a multi-venue group, it probably isn't your tool.",
  },
  {
    q: 'Does it work on my phone?',
    a: 'Yes. Shakewise runs in the browser on any phone, and you can add it to your home screen so it opens like an app.',
  },
];

/** The questions as an open list, plus FAQPage markup for search engines and AI assistants. */
export default function FaqSection() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
  return (
    <section className="flex flex-col gap-4" aria-labelledby="faq-heading" data-testid="faq">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
      <h2 id="faq-heading" className="font-serif text-3xl text-cream">
        Questions bar owners ask
      </h2>
      <div className="divide-y divide-line rounded-2xl border border-line bg-panel">
        {FAQS.map((f) => (
          <details key={f.q} className="group px-5 py-4">
            <summary className="cursor-pointer list-none text-cream marker:hidden">
              <span className="flex items-start justify-between gap-4">
                {f.q}
                <span className="text-brass transition-transform group-open:rotate-45" aria-hidden>
                  +
                </span>
              </span>
            </summary>
            <p className="mt-2 text-sm text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
