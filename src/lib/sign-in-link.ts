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

const STASH_KEY = 'shakewise:sign-in-link';

/** True when an address's #fragment is a sign-in link (tokens or a link error). */
export function isSignInHash(hash: string): boolean {
  return /(^|[#&])(access_token|refresh_token|error_code)=/.test(hash);
}

/**
 * Runs first thing, before analytics starts: moves a sign-in link out of the address bar into
 * this tab's session storage, so the tokens are never recorded with the page address.
 * The Supabase client picks it up from there (takeStashedSignInHash).
 */
export function stashSignInLinkFromUrl(): void {
  if (typeof window === 'undefined' || !isSignInHash(window.location.hash)) return;
  try {
    window.sessionStorage.setItem(STASH_KEY, window.location.hash);
  } catch {
    return; // no storage (private mode quirks): leave the link where it is for Supabase to read
  }
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}

/** The sign-in link moved aside by stashSignInLinkFromUrl, once. */
export function takeStashedSignInHash(): string {
  try {
    const hash = window.sessionStorage.getItem(STASH_KEY) ?? '';
    window.sessionStorage.removeItem(STASH_KEY);
    return hash;
  } catch {
    return '';
  }
}

/** Removes sign-in tokens from any address-like text (for analytics). */
export function scrubSignInTokens(text: string): string {
  if (!/access_token|refresh_token|provider_token/.test(text)) return text;
  return text
    .replace(/#[^\s]*?(access_token|refresh_token|provider_token)=[^\s]*/g, '')
    .replace(/((?:access_token|refresh_token|provider_token)=)[^&#\s]*/g, '$1[removed]');
}

/** Scrubs every text value in an analytics event's properties (and $set / $set_once). */
export function scrubEventProperties<T extends Record<string, unknown> | undefined>(props: T): T {
  if (!props) return props;
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'string') (props as Record<string, unknown>)[k] = scrubSignInTokens(v);
    else if (v && typeof v === 'object' && !Array.isArray(v) && (k === '$set' || k === '$set_once')) {
      scrubEventProperties(v as Record<string, unknown>);
    }
  }
  return props;
}

/**
 * Apps like Instagram open links in their own browser. A sign-in link tapped in the Mail app then
 * opens in Safari or Chrome instead, and this browser stays signed out, so the code is the way in.
 */
export function inAppBrowserName(userAgent: string): string | null {
  if (/Instagram/i.test(userAgent)) return 'Instagram';
  if (/Barcelona/.test(userAgent)) return 'Threads';
  if (/FBAN\/Messenger|MessengerForiOS|FB_IAB\/MESSENGER/i.test(userAgent)) return 'Messenger';
  if (/FBAN|FBAV|FB_IAB/.test(userAgent)) return 'Facebook';
  if (/musical_ly|TikTok|BytedanceWebview/i.test(userAgent)) return 'TikTok';
  if (/Snapchat/i.test(userAgent)) return 'Snapchat';
  if (/LinkedInApp/i.test(userAgent)) return 'LinkedIn';
  if (/\bLine\//.test(userAgent)) return 'LINE';
  return null;
}
