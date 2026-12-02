import { readReportRequest, renderReportEmail } from '@/lib/menu-report';
import { errorResponse, getAdminDb, siteOrigin, userFromRequest } from '@/lib/server/stripe';

/** Reports per account per day. Each is an email from shakewise.app. */
const DAILY_REPORT_LIMIT = 5;

/**
 * Emails the Menu check-up to the signed-in person, and only to them: the address comes from
 * their account, never from the request, so this can't be used to send mail to anyone else.
 */
export async function POST(req: Request) {
  const db = getAdminDb();
  if (!db) return errorResponse(503, "Emailing reports isn't set up yet.");
  const user = await userFromRequest(req, db);
  if (!user?.email) return errorResponse(401, 'Sign in first, then try again.');
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return errorResponse(503, "Emailing reports isn't set up yet.");

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const read = readReportRequest(body);
  if ('error' in read) return errorResponse(400, read.error);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await db
    .from('report_emails')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', since);
  if (countError) {
    console.error('Report limit check failed', countError);
    return errorResponse(503, "Emailing reports isn't set up yet.");
  }
  if ((count ?? 0) >= DAILY_REPORT_LIMIT) {
    return errorResponse(429, `That's ${DAILY_REPORT_LIMIT} reports today, the daily limit. Try again tomorrow.`);
  }

  const email = renderReportEmail(read.lines, siteOrigin(req));
  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.REPORT_FROM_EMAIL ?? 'Shakewise <reports@shakewise.app>',
      to: [user.email],
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  }).catch((err: unknown) => {
    console.error('Report email failed', err);
    return null;
  });
  if (!sent?.ok) {
    console.error('Report email refused', sent?.status, await sent?.text().catch(() => ''));
    return errorResponse(502, "The report couldn't be sent just now. Try again in a minute.");
  }

  await db.from('report_emails').insert({ user_id: user.id, line_count: read.lines.length });
  return Response.json({ sentTo: user.email });
}
