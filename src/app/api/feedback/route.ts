import { createHash } from 'node:crypto';
import { plausibleEmail, renderFeedbackEmail, REPLY_TO } from '@/lib/emails';
import { sendEmail } from '@/lib/server/email';
import { corsHeaders, fromSister } from '@/lib/server/sister-cors';
import { getAdminDb, userFromRequest } from '@/lib/server/stripe';

/** Notes per sender per day, so the button can't be used to flood the inbox. */
const DAILY_LIMIT = 10;

const METHODS = 'POST, OPTIONS';

/** Searwise's Contact form posts here from its own site: the browser checks first. */
export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req, METHODS) });
}

/**
 * Feedback from the in-app button, or a message from the Contact form: saved, then emailed to
 * Steven. Signed in or not. A contact message needs an email to reply to. Searwise's Contact form
 * sends here too (the apps share accounts), and is marked as Searwise.
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req, METHODS);
  const errorResponse = (status: number, error: string) => Response.json({ error }, { status, headers });
  const app = fromSister(req) ? 'Searwise' : 'Shakewise';
  const db = getAdminDb();
  if (!db) return errorResponse(503, "Feedback isn't set up yet. Email stevesorrentini@gmail.com instead.");

  let body: { message?: unknown; email?: unknown; context?: unknown; website?: unknown; kind?: unknown; name?: unknown } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    body = {};
  }
  // A hidden field people never fill in: bots do.
  if (typeof body.website === 'string' && body.website.trim()) return Response.json({ ok: true }, { headers });
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 3) return errorResponse(400, 'Write a few words first.');
  if (message.length > 2000) return errorResponse(400, 'That’s a bit long. Keep it under 2,000 characters.');
  const kind = body.kind === 'contact' ? 'contact' : 'feedback';
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const page = typeof body.context === 'string' ? body.context.slice(0, 120) : '';
  // Contact messages are told apart from feedback in the same table by their context.
  const from = app === 'Searwise' ? 'Searwise' : '';
  const context = (kind === 'contact' ? ['Contact', from, name, page] : [from, page]).filter(Boolean).join(' · ').slice(0, 120);

  const user = await userFromRequest(req, db);
  const email = user?.email ?? plausibleEmail(body.email);
  if (kind === 'contact' && !email) return errorResponse(400, 'Add your email so we can reply.');
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const sender = user ? `u:${user.id}` : `ip:${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db.from('feedback').select('id', { count: 'exact', head: true }).eq('sender', sender).gte('created_at', since);
  if (countError) {
    console.error('Feedback limit check failed', countError);
    return errorResponse(503, "Feedback isn't set up yet. Email stevesorrentini@gmail.com instead.");
  }
  if ((count ?? 0) >= DAILY_LIMIT) return errorResponse(429, "That's plenty for today. Thank you! Send more tomorrow.");

  const { error } = await db.from('feedback').insert({ user_id: user?.id ?? null, email, message, context, sender });
  if (error) {
    console.error('Feedback save failed', error);
    return errorResponse(503, "Couldn't send that just now. Try again in a minute.");
  }
  await sendEmail({
    ...renderFeedbackEmail({ message, email, context: page, signedIn: Boolean(user), kind, name, app }),
    from: process.env.REPORT_FROM_EMAIL ?? 'Shakewise <reports@shakewise.app>',
    to: process.env.FEEDBACK_TO_EMAIL ?? REPLY_TO,
    ...(email ? { replyTo: email } : {}),
  });
  return Response.json({ ok: true }, { headers });
}
