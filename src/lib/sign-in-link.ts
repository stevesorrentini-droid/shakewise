/**
 * The email sign-in link lands on the site as
 *   /#access_token=…&refresh_token=…&expires_at=…        (it worked)
 *   /#error=access_denied&error_code=otp_expired&…       (expired or already used)
 * We read it ourselves (instead of letting Supabase do it) so the address can be cleaned
 * with history.replaceState. Supabase clears it with `location.hash = ''`, which adds a new
 * history entry and leaves the tokens one Back press away on a shared computer.
 */
export type SignInLink =
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string };

export const EXPIRED_LINK_MESSAGE = 'That sign-in link has expired or was already used. Enter your email for a new one.';
export const BROKEN_LINK_MESSAGE = "That sign-in link didn't work. Enter your email for a new one.";

export function parseSignInLink(hash: string): SignInLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) return { kind: 'session', accessToken, refreshToken };
  if (params.get('error') || params.get('error_code')) {
    const code = params.get('error_code') ?? '';
    const description = params.get('error_description') ?? '';
    const expired = code === 'otp_expired' || /expired|invalid/i.test(description);
    return { kind: 'error', message: expired ? EXPIRED_LINK_MESSAGE : BROKEN_LINK_MESSAGE };
  }
  return null;
}
