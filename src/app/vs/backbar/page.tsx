import type { Metadata } from 'next';
import Link from 'next/link';
import { authorPerson } from '@/lib/author';
import { PRO_PRICE_LABEL, PRO_TRIAL_DAYS } from '@/lib/billing';
import { ORGANIZATION_ID, jsonLd } from '@/lib/organization';

const CHECKED = 'December 31, 2026';

export const metadata: Metadata = {
  title: { absolute: 'Shakewise vs Backbar (2026): pricing and features compared' },
  description: 'Shakewise vs Backbar for one bar: price per venue, the free plan, voice counting, invoice scanning and POS sales, plus when Backbar is the better fit.',
  alternates: { canonical: '/vs/backbar' },
  openGraph: {
    type: 'article',
    siteName: 'Shakewise',
    url: '/vs/backbar',
    title: 'Shakewise vs Backbar (2026): pricing and features compared',
    images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }],
  },
};

/** The comparison as an article (schema.org): who wrote it and when it was last checked. */
const PAGE_DATA = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'Shakewise vs Backbar (2026): pricing and features compared',
  url: 'https://www.shakewise.app/vs/backbar',
  mainEntityOfPage: 'https://www.shakewise.app/vs/backbar',
  dateModified: '2026-12-31',
  author: authorPerson(),
  publisher: { '@id': ORGANIZATION_ID },
};

/**
 * One honest comparison page. Backbar's side is only what its own pricing page says (getbackbar.com/
 * pricing, checked on CHECKED): re-check it and update CHECKED whenever this page changes.
 */
const ROWS: { topic: string; shakewise: string; backbar: string }[] = [
  {
    topic: 'Price for one bar',
    shakewise: `Free calculator. Pro is ${PRO_PRICE_LABEL}, billed monthly: $348 a year.`,
    backbar: 'Basic $0. Essential $99/month, or $79/month paid yearly. Professional $149/month, or $129/month paid yearly. Per location.',
  },
  {
    topic: 'Contract and setup fee',
    shakewise: 'Month to month. No setup fee. Cancel anytime.',
    backbar: 'Monthly or yearly plans (yearly is paid up front). No setup fee listed.',
  },
  {
    topic: 'Free trial',
    shakewise: `${PRO_TRIAL_DAYS} days of Pro. A card is needed to start it.`,
    backbar: 'One month free on Essential or Professional.',
  },
  {
    topic: 'Free plan',
    shakewise: 'Cost any pour, cocktail, batch, wine and beer, and price the menu to a target cost %. No account needed, no recipe limit.',
    backbar: 'Basic: one location, up to 10 recipes, limited drink costing.',
  },
  {
    topic: 'Counting inventory',
    shakewise: 'Count by voice ("Tito\'s, three and a half"), or type full bottles and tenths. Printable count sheet. Pro.',
    backbar: 'Counts in the app. Voice counting is not listed on its pricing page.',
  },
  {
    topic: 'Invoices',
    shakewise: 'Scan a PDF or photo of an invoice; each line is read and matched to your bottles. Free with an account.',
    backbar: 'Invoices synced with inventory on Professional.',
  },
  {
    topic: 'POS sales',
    shakewise: 'Connect Toast and pull sales for each count, or upload the item sales report from any other POS (Excel, CSV, PDF or a photo). Pro.',
    backbar: 'Direct POS integrations with select systems for real-time depletions.',
  },
  {
    topic: 'Variance and cost %',
    shakewise: 'Variance by bottle and beverage cost % by month. Pro.',
    backbar: 'Sales, variance, profit and cost of goods reports; the full reports are on Professional.',
  },
  {
    topic: 'More than one location',
    shakewise: 'Priced per venue, but built for single-venue bars and restaurants.',
    backbar: 'Paid plans can add locations, charged per location.',
  },
];

export default function VsBackbarPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-10 px-5 py-10 leading-relaxed text-cream/90 sm:px-8">
      <header className="flex flex-col gap-3">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Shakewise vs Backbar</h1>
        <p className="max-w-2xl text-muted">
          Shakewise and Backbar are both apps that help a bar cost its drinks and count its inventory. Here is how they differ on price, the free plan, counting, invoices
          and sales reports, side by side. Backbar&apos;s details are from{' '}
          <a href="https://getbackbar.com/pricing" className="text-brass underline" rel="noopener" target="_blank">
            its pricing page
          </a>
          , checked on {CHECKED}.
        </p>
      </header>

      <section className="flex flex-col gap-4" aria-labelledby="side-by-side">
        <h2 id="side-by-side" className="font-serif text-3xl text-cream">
          How do Shakewise and Backbar compare side by side?
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-line">
          <table className="w-full min-w-[560px] text-left text-sm" data-testid="vs-table">
            <thead className="bg-panel text-cream">
              <tr>
                <th className="w-1/5 px-4 py-3 font-medium"> </th>
                <th className="px-4 py-3 font-medium">Shakewise</th>
                <th className="px-4 py-3 font-medium">Backbar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {ROWS.map((r) => (
                <tr key={r.topic}>
                  <th scope="row" className="px-4 py-3 font-medium text-cream">
                    {r.topic}
                  </th>
                  <td className="px-4 py-3 text-cream/90">{r.shakewise}</td>
                  <td className="px-4 py-3 text-muted">{r.backbar}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How much do Shakewise and Backbar cost over a year?</h2>
        <p>
          For one bar, Shakewise Pro is $29 × 12 = <b className="text-cream">$348 a year</b>. Backbar Essential is $948 a year paid yearly or
          $1,188 month to month. Backbar Professional is $1,548 paid yearly or $1,788 month to month.
        </p>
        <p>
          Over three years, that is $1,044 for Shakewise Pro and $2,844 for Backbar Essential paid yearly. Both charge per location, so a second
          bar doubles either number. Neither lists a setup fee.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">What does each free plan let you do?</h2>
        <p>
          The Shakewise free plan is the whole calculator, with no account and no recipe limit. It costs spirits, cocktails, batches, wine,
          sake and beer. It also gives the menu price that hits your target cost %. With a free account, you can scan invoices into your price
          list too.
        </p>
        <p>
          Backbar Basic is free for one location. Its pricing page lists up to 10 recipes and limited drink costing. The full sales,
          variance and cost of goods reports are on Professional.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How does counting inventory work in each app?</h2>
        <p>
          In Shakewise, a count is a sheet of your bottles with full bottles and tenths of the open one. You can type it, or tap Start counting
          and walk the bar saying each bottle: &ldquo;Tito&apos;s, three and a half. Campari two.&rdquo; The AI matches each name to your list,
          and you check the sheet before saving. House-made syrups and batches are counted the same way.
        </p>
        <p>
          A Shakewise count also fills in what came in since the last one, from the invoices you scanned. The order list then splits by the
          vendor that last delivered each bottle. Backbar counts in its app too. Its pricing page doesn&apos;t say how a count is entered, so
          ask to see one in a demo.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How do sales from your POS get into each app?</h2>
        <p>
          Shakewise connects to Toast: you pull the sales for the days a count covers. With any other POS, you upload the item sales report
          (the product mix) as Excel, CSV, PDF or a photo. Shakewise reads the quantities sold and skips food, totals, comps and voids. It then
          shows variance by bottle: what the count says was used against what the sales explain.
        </p>
        <p>
          Backbar lists direct POS integrations with select systems, which update stock as drinks sell. If your POS is on its list and you want
          stock to move on its own, that is a real difference.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">How do you switch to Shakewise from a spreadsheet or another app?</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Cost a few of your pours on the free calculator. No account is needed.</li>
          <li>Start the {PRO_TRIAL_DAYS}-day Pro trial. A card is needed to start it.</li>
          <li>
            Import the bottle list you already keep: Excel, CSV, PDF, a photo, or a Google Sheets link. If you are leaving another app, export
            your bottle list as a spreadsheet first. You see what is new before anything is saved.
          </li>
          <li>Scan your latest invoices, so every bottle has its current cost.</li>
          <li>Do your first count, by voice or by hand.</li>
          <li>After your next count, pull sales from Toast or upload your sales report to see variance.</li>
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">When is Backbar the better fit?</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            You want stock to update on its own as drinks sell. Shakewise connects to Toast, but you pull the sales when you do a count; with any
            other POS, you upload a sales report.
          </li>
          <li>You run several locations: Backbar&apos;s paid plans add locations, and Shakewise is built for one venue.</li>
          <li>You want a tool that has been around longer, with a bigger customer base behind it.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-serif text-3xl text-cream">When is Shakewise the better fit?</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>You run one bar or restaurant and want the costing free and the counting for {PRO_PRICE_LABEL}.</li>
          <li>You&apos;d rather say the count out loud than tap through every bottle.</li>
          <li>You want to cost a pour right now, before making an account.</li>
        </ul>
        <div className="mt-2 flex flex-wrap gap-3">
          <Link href="/" className="rounded-full bg-brass px-6 py-3 font-medium text-ink" data-testid="vs-try">
            Cost a pour now, free
          </Link>
          <Link href="/pricing" className="rounded-full border border-brass px-6 py-3 font-medium text-brass hover:bg-brass/10">
            See pricing
          </Link>
        </div>
      </section>

      <p className="text-xs text-muted">
        Prices are in US dollars, before tax. Backbar is a trademark of its owner; Shakewise isn&apos;t affiliated with it. Spot something
        out of date? Email stevesorrentini@gmail.com and it gets fixed.
      </p>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(PAGE_DATA) }} />
    </main>
  );
}
