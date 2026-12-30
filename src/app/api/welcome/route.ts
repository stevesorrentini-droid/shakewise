import { renderWelcomeEmail, WELCOME_FROM, WELCOME_SINCE, welcomeReplyTo } from '@/lib/emails';
import { sendEmail } from '@/lib/server/email';
import { heycatchEvent } from '@/lib/server/heycatch';
import { errorResponse, getAdminDb, siteOrigin } from '@/lib/server/stripe';

/**
 * The welcome email, once per account: the browser asks after sign-in, and the welcome_emails
 * table makes sure it only ever goes out once. Accounts made before WELCOME_SINCE are marked as
 * done without an email. It always goes to the account's own address, never one from the request.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, 'Not set up.');
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return errorResponse(401, 'Sign in first.');
  const { data, error } = await db.auth.getUser(token);
  const user = data?.user;
  if (error || !user?.email) return errorResponse(401, 'Sign in first.');

  // Claim the account first: if two tabs ask at once, only one gets to send.
  const isNew = Date.parse(user.created_at) >= Date.parse(WELCOME_SINCE);
  const { error: claimError } = await db.from('welcome_emails').insert({ user_id: user.id, sent: isNew });
  if (claimError) {
    // 23505: already sent (or skipped). Anything else: the table isn't there yet.
    if (claimError.code === '23505') return Response.json({ sent: false, reason: 'already' });
    console.error('Welcome claim failed', claimError);
    return errorResponse(503, 'Not set up.');
  }
  if (!isNew) return Response.json({ sent: false, reason: 'older account' });
  // A new account, claimed here exactly once: the sign-up for HeyCatch, joined to this visit.
  await heycatchEvent('signup_completed', user.id, undefined, req);

  const sent = await sendEmail({ ...renderWelcomeEmail(siteOrigin(req)), from: process.env.WELCOME_FROM_EMAIL ?? WELCOME_FROM, to: user.email, replyTo: welcomeReplyTo() });
  // Not sent: let a later sign-in try again.
  if (!sent) await db.from('welcome_emails').delete().eq('user_id', user.id);
  return Response.json({ sent });
}
