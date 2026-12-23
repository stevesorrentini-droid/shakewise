/**
 * Emails Shakewise sends by itself: the welcome email (once per new account) and new feedback
 * (to Steven). Pure functions only, so the words are easy to test.
 */

import { BETA_ENDS_AT, BETA_ENDS_LABEL, PRO_PRICE_LABEL, PRO_TRIAL_DAYS } from './billing';
import { escapeHtml } from './menu-report';

export type Email = { subject: string; html: string; text: string };

/** Accounts made before this didn't get a welcome email, so they don't get a late one either. */
export const WELCOME_SINCE = '2026-12-07T00:00:00Z';

/** Who Shakewise emails come from, and where replies go. */
export const WELCOME_FROM = 'Steven at Shakewise <steven@shakewise.app>';
export const REPLY_TO = 'stevesorrentini@gmail.com';

/**
 * Where replies to the welcome email go. A Gmail Reply-To on mail from shakewise.app is a known
 * spam signal, so once steven@shakewise.app forwards to Gmail, set REPLY_TO_EMAIL to it in Vercel.
 */
export function welcomeReplyTo(env: Record<string, string | undefined> = process.env): string {
  return env.REPLY_TO_EMAIL?.trim() || REPLY_TO;
}

const wrap = (inner: string) => `<!doctype html><html><body style="margin:0;background:#f6f2ea;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1a16;">
<div style="max-width:560px;margin:0 auto;padding:28px 18px;font-size:15px;line-height:1.55;">
<p style="margin:0;font-size:12px;letter-spacing:3px;color:#9a7b3f;">SHAKEWISE</p>
${inner}
</div></body></html>`;

/** The welcome email: three things to try, what the beta means, and how to say what's missing. */
export function renderWelcomeEmail(siteUrl: string, now = Date.now(), betaEnds = Date.parse(BETA_ENDS_AT)): Email {
  const site = escapeHtml(siteUrl);
  const inBeta = now < betaEnds;
  const plan = inBeta
    ? `Everything in Shakewise, Pro included, is free during the beta, until ${BETA_ENDS_LABEL}. After that the calculator stays free, and Pro is ${PRO_PRICE_LABEL} with a ${PRO_TRIAL_DAYS}-day free trial.`
    : `The calculator is free. Pro (inventory, sales reports, imports, price alerts and exports) is ${PRO_PRICE_LABEL}, and starts with a ${PRO_TRIAL_DAYS}-day free trial.`;
  const tries: [string, string][] = [
    ['Cost a pour', 'Pick a bottle, put in what you pay, and see the price that hits your target cost %.'],
    ['Build a cocktail', 'Add every ingredient, down to the house syrup and the bitters, and get the cost per drink.'],
    ['Scan an invoice', 'Snap your distributor invoice. Prices fill in, and drinks a price rise pushed over target get flagged.'],
  ];
  const html = wrap(`<h1 style="margin:6px 0 12px;font-family:Georgia,serif;font-weight:600;font-size:28px;">Welcome to Shakewise</h1>
<p style="margin:0 0 14px;">Thanks for signing up. I built Shakewise after years behind the bar, to answer one question fast: what does this drink actually cost us?</p>
<p style="margin:0 0 8px;"><strong>Three things to try first:</strong></p>
<ol style="margin:0 0 16px;padding-left:20px;">
${tries.map(([t, d]) => `<li style="margin-bottom:8px;"><strong>${t}.</strong> ${d}</li>`).join('\n')}
</ol>
<p style="margin:0 0 16px;">${escapeHtml(plan)}</p>
<p style="margin:0 0 20px;"><a href="${site}" style="display:inline-block;background:#1d1a16;color:#efe6d2;text-decoration:none;padding:10px 18px;border-radius:6px;">Open Shakewise</a></p>
<p style="margin:0 0 6px;">Something missing or not working? Tap <strong>Feedback</strong> at the bottom of the page, or just reply to this email. I read every one.</p>
<p style="margin:16px 0 0;">Cheers,<br>Steven Sorrentini<br><span style="color:#7a7266;font-size:13px;">Founder, Shakewise</span></p>
<p style="margin:24px 0 0;font-size:12px;color:#7a7266;">You got this because you made an account at ${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}. It's the only welcome email we send.</p>`);
  const text = [
    'Welcome to Shakewise',
    '',
    'Thanks for signing up. I built Shakewise after years behind the bar, to answer one question fast: what does this drink actually cost us?',
    '',
    'Three things to try first:',
    ...tries.map(([t, d], i) => `${i + 1}. ${t}. ${d}`),
    '',
    plan,
    '',
    `Open Shakewise: ${siteUrl}`,
    '',
    "Something missing or not working? Tap Feedback at the bottom of the page, or just reply to this email. I read every one.",
    '',
    'Cheers,',
    'Steven Sorrentini',
    'Founder, Shakewise',
  ].join('\n');
  return { subject: 'Welcome to Shakewise', html, text };
}

export type FeedbackNote = {
  message: string;
  email: string | null;
  context: string;
  signedIn: boolean;
  /** From the Contact form (a question, a demo) rather than Feedback. */
  kind?: 'feedback' | 'contact';
  name?: string;
  /** Which app it came from: Searwise's Contact form sends here too. */
  app?: 'Shakewise' | 'Searwise';
};

/** New feedback, or a message from the Contact form, to Steven. */
export function renderFeedbackEmail(n: FeedbackNote): Email {
  const contact = n.kind === 'contact';
  const name = n.name?.trim() || '';
  const who = [name, n.email ? n.email : n.signedIn ? 'a signed-in account (no email)' : 'someone not signed in'].filter(Boolean).join(' · ');
  const firstLine = n.message.trim().split('\n')[0].slice(0, 60);
  const html = wrap(`<h1 style="margin:6px 0 12px;font-family:Georgia,serif;font-weight:600;font-size:24px;">${contact ? 'New message' : 'New feedback'}</h1>
<p style="margin:0 0 4px;color:#5f584e;font-size:13px;">From ${escapeHtml(who)}${n.context ? ` · on ${escapeHtml(n.context)}` : ''}</p>
<div style="margin:12px 0 0;padding:14px;background:#fff;border:1px solid #e7e1d6;white-space:pre-wrap;">${escapeHtml(n.message.trim())}</div>
${n.email ? `<p style="margin:14px 0 0;font-size:13px;">Reply to this email to answer them.</p>` : ''}`);
  const text = [`${contact ? 'New message' : 'New feedback'} from ${who}${n.context ? ` (on ${n.context})` : ''}:`, '', n.message.trim()].join('\n');
  return {
    subject: contact
      ? `${n.app ?? 'Shakewise'} contact${name ? ` from ${name.slice(0, 40)}` : ''}: ${firstLine}`
      : `${n.app ?? 'Shakewise'} feedback: ${firstLine}`,
    html,
    text,
  };
}

/** A plausible email address (for the optional "where can I reply?" box). */
export function plausibleEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim();
  return e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}
