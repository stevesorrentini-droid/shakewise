import { SISTER } from '../app-switch';

/**
 * Cross-site access for the other app only (Searwise asking for this bar's count report).
 * The request still needs the person's own sign-in token; this only lets the other app's pages
 * read the answer. Both www. and the bare address are allowed, and localhost for development.
 */
export function sisterOrigins(): string[] {
  const out: string[] = [];
  if (SISTER) {
    const url = new URL(SISTER.url);
    const bare = url.hostname.replace(/^www\./, '');
    out.push(`${url.protocol}//${bare}`, `${url.protocol}//www.${bare}`);
  }
  if (process.env.NODE_ENV !== 'production') out.push('http://localhost:3000', 'http://localhost:3100');
  return out;
}

/** Is this request from the other app's pages? (Browsers set Origin; pages can't fake it.) */
export function fromSister(req: Request): boolean {
  const origin = req.headers.get('origin');
  return Boolean(origin && sisterOrigins().includes(origin));
}

export function corsHeaders(req: Request, methods = 'GET, OPTIONS'): Record<string, string> {
  if (!fromSister(req)) return {};
  const origin = req.headers.get('origin')!;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-shakewise-venue',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}
