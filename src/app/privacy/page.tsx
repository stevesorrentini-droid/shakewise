import type { Metadata } from 'next';
import SocialLinks from '@/components/SocialLinks';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy · Shakewise',
  description: 'What Shakewise collects, why, who helps run it, and how to delete your account.',
  alternates: { canonical: '/privacy' },
  // Its own title and address when shared; the picture is the site's (a page's own openGraph replaces the inherited one).
  openGraph: { type: 'website', siteName: 'Shakewise', url: '/privacy', title: 'Privacy · Shakewise', images: [{ url: '/opengraph-image.png', width: 1200, height: 627 }] },
};

/** Who to write to about privacy. Also shown on Google's and Apple's sign-in screens. */
const CONTACT = 'stevesorrentini@gmail.com';
const UPDATED = 'December 30, 2026';

/**
 * The privacy policy, in plain words. Keep it true: when the app starts collecting something new or
 * uses a new service, update this page (and UPDATED) in the same change.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-10 text-cream/90 sm:px-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="inline-flex min-h-6 items-center self-start text-xs uppercase tracking-[0.3em] text-brass">
          Shakewise
        </Link>
        <h1 className="font-serif text-5xl text-cream">Privacy</h1>
        <p className="text-sm text-muted">Last updated {UPDATED}</p>
      </header>

      <Section title="The short version">
        <ul className="list-disc space-y-2 pl-5">
          <li>The calculator works without an account. Without one, your prices and cocktails stay on your device.</li>
          <li>With an account, we keep your email and your bar&apos;s data (prices, cocktails, counts) so they&apos;re there on every device.</li>
          <li>We don&apos;t sell your information, show ads, or share your bar&apos;s numbers with anyone.</li>
          <li>You can delete your account and everything in it at any time.</li>
        </ul>
      </Section>

      <Section title="What we collect">
        <Item title="Your account">
          Your email address. If you sign in with Google or Apple, also the name (and, from Google, the profile picture
          address) they share. Apple lets you hide your real email; then we only get a private Apple address that forwards
          to you.
        </Item>
        <Item title="Your bar's data">
          What you enter or save: bottles and prices, cocktails and specs, menu prices, inventory counts, pars, deliveries
          and the drinks-sold numbers from sales reports.
        </Item>
        <Item title="Files you upload">
          Invoices, sales reports and bottle lists are read once to fill in your data, then discarded. We don&apos;t keep the
          file. We keep a small log (the file type, its size, how many lines were read and when) to apply daily limits.
        </Item>
        <Item title="If you connect Toast">
          An owner or Manager can connect a venue to Toast with the venue&apos;s read-only Toast API credentials. We keep the
          API address, client ID and location ID, and the client secret encrypted; nobody can see the secret after it&apos;s saved.
          When you pull sales, we read that location&apos;s orders from Toast for the dates you pick and total the items sold. The
          orders themselves aren&apos;t kept, only the totals you save to a count. Shakewise can&apos;t change anything in Toast.
          Disconnecting deletes the credentials.
        </Item>
        <Item title="Counting by voice">
          Your phone or browser turns speech into text (Safari uses Apple&apos;s speech service, Chrome uses Google&apos;s). Shakewise
          only receives the text, and only when you tap to fill in your count. We don&apos;t record or keep audio.
        </Item>
        <Item title="How the site is used">
          Pages viewed, buttons tapped, errors, device and browser type, and an approximate location (city level, worked
          out from your internet address). We use this to see which tools help and where people get stuck. We don&apos;t record
          your screen, and we strip sign-in codes and links before anything is sent.
        </Item>
        <Item title="Feedback">
          What you write with the Feedback button, the tab you had open, and the email address you give (or your
          account&apos;s, if you&apos;re signed in), so we can reply. It&apos;s emailed to Steven and kept with your feedback.
        </Item>
        <Item title="Payments">
          Pro subscriptions are handled by Stripe. Your card details go straight to Stripe; we never see or store your
          card number. We keep your subscription status and the dates it starts and ends.
        </Item>
      </Section>

      <Section title="Who helps run Shakewise">
        <p>These companies process data for us, only to provide the service:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong className="text-cream">Supabase</strong>: sign-in and the database that holds your account and bar data.</li>
          <li><strong className="text-cream">Vercel</strong>: hosts the website.</li>
          <li><strong className="text-cream">Anthropic</strong>: the AI that reads uploaded invoices, sales reports, bottle lists and voice counts, and answers questions you type to Barback, the help assistant. Anthropic doesn&apos;t use this data to train its models.</li>
          <li><strong className="text-cream">PostHog</strong>: site usage analytics (stored in the US).</li>
          <li><strong className="text-cream">HeyCatch</strong>: site usage analytics and which link or post brought you here.</li>
          <li><strong className="text-cream">Stripe</strong>: subscriptions and payments.</li>
          <li><strong className="text-cream">Toast</strong>: only if a venue connects it; Shakewise reads that location&apos;s orders.</li>
          <li><strong className="text-cream">Resend</strong>: sends emails you ask for, such as a report to your own address, and one welcome email when you make an account.</li>
          <li><strong className="text-cream">Google and Apple</strong>: only if you choose to sign in with them.</li>
        </ul>
      </Section>

      <Section title="Keeping and deleting">
        <p>
          We keep your account and bar data until you delete it. To delete your account and everything in it, email{' '}
          <a className="text-brass underline" href={`mailto:${CONTACT}?subject=Delete%20my%20Shakewise%20account`}>
            {CONTACT}
          </a>{' '}
          from the address you sign in with. We&apos;ll confirm within 7 days. You can also ask for a copy of your data the same
          way. Data saved only on your device is removed when you clear your browser&apos;s site data.
        </p>
      </Section>

      <Section title="Cookies and device storage">
        <p>
          We use your browser&apos;s storage to keep you signed in, remember what you entered, and count visits. We don&apos;t use
          advertising cookies or trackers.
        </p>
      </Section>

      <Section title="Who Shakewise is for">
        <p>Shakewise is a tool for bar and restaurant businesses and isn&apos;t meant for anyone under 21.</p>
      </Section>

      <Section title="Changes and questions">
        <p>
          If this policy changes in a way that matters, we&apos;ll update the date above and tell account holders by email.
          Questions:{' '}
          <a className="text-brass underline" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>
          .
        </p>
      </Section>

      <footer className="mt-auto flex flex-wrap gap-4 border-t border-line pt-6 text-xs text-muted/70">
        <Link href="/" className="inline-flex min-h-6 items-center underline">
          Back to Shakewise
        </Link>
        <Link href="/terms" className="inline-flex min-h-6 items-center underline">
          Terms
        </Link>
        <SocialLinks />
      </footer>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 leading-relaxed">
      <h2 className="font-serif text-2xl text-cream">{title}</h2>
      {children}
    </section>
  );
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-medium text-cream">{title}</h3>
      <p className="text-cream/80">{children}</p>
    </div>
  );
}
