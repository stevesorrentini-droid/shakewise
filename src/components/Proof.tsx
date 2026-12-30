import Link from 'next/link';
import { FOUNDER, NAMED_VENUES, QUOTES, USAGE } from '@/lib/proof';

/** A small, dated usage line: a real number from analytics, never a rounded one. */
export function UsageLine({ className = '' }: { className?: string }) {
  return (
    <p className={'text-sm text-muted ' + className} data-testid="usage-line">
      <b className="text-cream">{USAGE.visitors.toLocaleString('en-US')}</b> people opened Shakewise in the last {USAGE.days} days
      {NAMED_VENUES.length > 0 && (
        <>
          {' · '}in use at <span className="text-cream">{NAMED_VENUES.join(', ')}</span>
        </>
      )}{' '}
      <span className="text-muted/70">(updated {USAGE.asOf})</span>
    </p>
  );
}

/** Customer quotes. Renders nothing until real ones are added to lib/proof.ts. */
export function QuoteStrip() {
  if (QUOTES.length === 0) return null;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="quotes-heading" data-testid="quotes">
      <h2 id="quotes-heading" className="font-serif text-3xl text-cream">
        From the bar
      </h2>
      <div className="grid gap-4 md:grid-cols-3">
        {QUOTES.slice(0, 3).map((q) => (
          <figure key={q.name + q.role} className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-5">
            <blockquote className="text-cream">“{q.text}”</blockquote>
            <figcaption className="text-sm text-muted">
              {q.name}, {q.role}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function Initials() {
  const initials = FOUNDER.name
    .split(' ')
    .map((w) => w[0])
    .join('');
  return (
    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-brass/60 font-serif text-xl text-brass" aria-hidden>
      {initials}
    </span>
  );
}

/** Who runs Shakewise: a name, a face (once there's a photo), why he built it, and how to reach him. */
export function FounderBlock({ withAboutLink = true }: { withAboutLink?: boolean }) {
  return (
    <div className="flex items-start gap-4 rounded-2xl border border-line bg-panel p-5" data-testid="founder">
      {FOUNDER.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={FOUNDER.photo} alt={FOUNDER.name} width={56} height={56} className="h-14 w-14 shrink-0 rounded-full object-cover" />
      ) : (
        <Initials />
      )}
      <div className="flex flex-col gap-1 text-sm">
        <p className="text-cream">Run by {FOUNDER.name}</p>
        <p className="text-muted">{FOUNDER.why}</p>
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          <a href={`mailto:${FOUNDER.email}`} className="inline-flex min-h-6 items-center text-brass underline">
            Email Steven
          </a>
          {FOUNDER.links.map((l) => (
            <a key={l.href} href={l.href} rel="me noopener" target="_blank" className="inline-flex min-h-6 items-center text-brass underline">
              {l.label}
            </a>
          ))}
          {withAboutLink && (
            <Link href="/about" className="inline-flex min-h-6 items-center text-brass underline" data-testid="about-link">
              Why Shakewise exists
            </Link>
          )}
        </p>
      </div>
    </div>
  );
}
