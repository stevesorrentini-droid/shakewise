import Image from "next/image";

/**
 * What else Shakewise does, as the jobs a bar does with it (not the app's tab names). Each has a
 * screenshot of the real app with example data (public/screens, retaken when the screens change).
 */
const JOBS: {
  id: string;
  title: string;
  body: string;
  points: string[];
  shot: string;
  w: number;
  h: number;
  alt: string;
  pro?: boolean;
}[] = [
  {
    id: "price-the-menu",
    title: "Price the menu at your target cost",
    body: "Put in what you pay for each bottle and Shakewise works out the cost of every pour, cocktail and batch, and the lowest price that keeps you at your target cost %. No more doing the math by hand when a rep changes a price.",
    points: [
      "Cost per ounce, per pour and per drink",
      "The price to charge at your target %",
      "The menu check-up flags drinks priced under target",
    ],
    shot: "/screens/price-the-menu.png",
    w: 576,
    h: 888,
    alt: "Shakewise costing a cocktail: cost per pour and the price to charge at the target cost %",
  },
  {
    id: "count-by-voice",
    title: "Count your back bar by voice",
    body: 'Walk the shelves and say it out loud: "Tito\'s, three and a half. Campari two." Shakewise fills in full bottles and tenths, values the count, and turns your pars into an order list.',
    points: [
      "Full bottles and tenths, kegs and cases",
      "Stock value by category",
      "An order list from your pars, split by vendor",
    ],
    shot: "/screens/count-by-voice.png",
    w: 868,
    h: 620,
    alt: "Shakewise inventory count: bottles with full and open amounts and the count value",
    pro: true,
  },
  {
    id: "see-whats-missing",
    title: "See what's missing against your sales reports",
    body: "Is it over-pours, or did the price go up? Upload the sales report from your POS and Shakewise shows what was poured against what sold, bottle by bottle, biggest dollar gap first. Price alerts flag the invoice jumps.",
    points: [
      "Variance by bottle, in dollars",
      "Beverage cost % by month",
      "Price alerts when an invoice price rises",
    ],
    shot: "/screens/see-whats-missing.png",
    w: 836,
    h: 428,
    alt: "Shakewise variance: what each bottle used against what the sales explain",
    pro: true,
  },
];

export default function JobSections() {
  return (
    <section
      className="flex flex-col gap-10"
      aria-labelledby="jobs-heading"
      data-testid="jobs"
    >
      <h2 id="jobs-heading" className="font-serif text-4xl text-cream">
        What bars use it for
      </h2>
      {JOBS.map((job, i) => (
        <article
          key={job.id}
          id={job.id}
          className="grid items-center gap-6 md:grid-cols-2"
          data-testid={`job-${job.id}`}
        >
          <div className={"flex flex-col gap-3 " + (i % 2 ? "md:order-2" : "")}>
            <h3 className="flex flex-wrap items-center gap-2 font-serif text-3xl text-cream">
              {job.title}
              {job.pro && (
                <span className="rounded-full border border-brass/60 px-2 py-0.5 font-sans text-[11px] uppercase tracking-wider text-brass">
                  Pro
                </span>
              )}
            </h3>
            <p className="text-muted">{job.body}</p>
            <ul className="flex flex-col gap-1 text-sm text-cream">
              {job.points.map((p) => (
                <li key={p}>· {p}</li>
              ))}
            </ul>
          </div>
          <figure className="flex flex-col gap-2">
            <Image
              src={job.shot}
              alt={job.alt}
              width={job.w}
              height={job.h}
              className={
                "rounded-2xl border border-line " +
                (job.w < 700 ? "mx-auto w-full max-w-sm" : "w-full")
              }
              sizes="(min-width: 768px) 50vw, 100vw"
            />
            <figcaption className="text-center text-xs text-muted/70">
              Example bar, example numbers
            </figcaption>
          </figure>
        </article>
      ))}
    </section>
  );
}
