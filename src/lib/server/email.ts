import type { Email } from '../emails';

/** Sends one email with Resend. True when Resend took it. Never throws. */
export async function sendEmail(o: Email & { from: string; to: string; replyTo?: string }): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: o.from,
      to: [o.to],
      subject: o.subject,
      html: o.html,
      text: o.text,
      ...(o.replyTo ? { reply_to: o.replyTo } : {}),
    }),
  }).catch((err: unknown) => {
    console.error('Email failed', err);
    return null;
  });
  if (!res?.ok) console.error('Email refused', res?.status, await res?.text().catch(() => ''));
  return Boolean(res?.ok);
}
