import { test, expect } from '@playwright/test';
import { BETA_ENDS_AT, billingLive, billingStartsAt } from '../../src/lib/billing';
import { codeGivesPro, codeProUntil, codeStartsAt, normalizeCode } from '../../src/lib/pro-codes';
import { plausibleEmail, renderFeedbackEmail, renderWelcomeEmail, REPLY_TO, welcomeReplyTo } from '../../src/lib/emails';

const BETA_END = Date.parse(BETA_ENDS_AT);
const DEC_10 = Date.parse('2026-12-10T15:00:00Z');
const FEB_1 = Date.parse('2027-02-01T15:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

test.describe('The end of the beta', () => {
  test('the beta ends at midnight Eastern on December 14, 2026', () => {
    expect(new Date(BETA_ENDS_AT).toLocaleString('en-US', { timeZone: 'America/New_York' })).toBe('12/14/2026, 12:00:00 AM');
  });

  test('billing switches on by itself only once its start time has passed', () => {
    const at = { enabled: undefined, starts: BETA_ENDS_AT };
    expect(billingLive(BETA_END - 1, at)).toBe(false);
    expect(billingLive(BETA_END, at)).toBe(true);
    expect(billingLive(FEB_1, at)).toBe(true);
  });

  test('without a start time it stays off, unless the on switch is set', () => {
    expect(billingLive(FEB_1, { enabled: undefined, starts: undefined })).toBe(false);
    expect(billingLive(DEC_10, { enabled: 'true', starts: undefined })).toBe(true);
    // A typo can't switch billing on.
    expect(billingStartsAt('next tuesday')).toBeNull();
    expect(billingLive(FEB_1, { enabled: 'false', starts: 'next tuesday' })).toBe(false);
  });
});

test.describe('Pro codes', () => {
  test('a code is read however it was typed or linked', () => {
    expect(normalizeCode(' sw-mike-4f7q ')).toBe('SW-MIKE-4F7Q');
    expect(normalizeCode('SW MIKE 4F7Q')).toBe('SWMIKE4F7Q');
    expect(normalizeCode('--sw--mike--')).toBe('SW-MIKE');
    expect(normalizeCode('ab')).toBeNull();
    expect(normalizeCode(42)).toBeNull();
    expect(normalizeCode('x'.repeat(41))).toBeNull();
  });

  test('used during the beta, the 30 days start when the beta ends', () => {
    expect(codeStartsAt(DEC_10, null)).toBe(BETA_END);
    expect(codeProUntil(DEC_10, 30, null).toISOString()).toBe('2027-01-13T05:00:00.000Z');
  });

  test('used after the beta, the 30 days start that day', () => {
    expect(codeProUntil(FEB_1, 30, null).getTime()).toBe(FEB_1 + 30 * DAY);
    // If billing starts on a different date, the days wait for that instead.
    const later = Date.parse('2027-03-01T05:00:00Z');
    expect(codeStartsAt(FEB_1, later)).toBe(later);
  });

  test('a code gives Pro until its last moment, then stops', () => {
    const row = { pro_until: '2027-01-31T05:00:00Z' };
    expect(codeGivesPro(row, Date.parse('2027-01-31T04:59:59Z'))).toBe(true);
    expect(codeGivesPro(row, Date.parse('2027-01-31T05:00:00Z'))).toBe(false);
    expect(codeGivesPro({ pro_until: null }, DEC_10)).toBe(false);
    expect(codeGivesPro(null, DEC_10)).toBe(false);
  });
});

test.describe('Emails', () => {
  test('welcome replies go to REPLY_TO_EMAIL when set, else the Gmail fallback', () => {
    expect(welcomeReplyTo({})).toBe(REPLY_TO);
    expect(welcomeReplyTo({ REPLY_TO_EMAIL: '  ' })).toBe(REPLY_TO);
    expect(welcomeReplyTo({ REPLY_TO_EMAIL: ' steven@shakewise.app ' })).toBe('steven@shakewise.app');
  });

  test('the welcome email says the beta runs until December 14, then how Pro works', () => {
    const e = renderWelcomeEmail('https://www.shakewise.app', DEC_10);
    expect(e.subject).toBe('Welcome to Shakewise');
    expect(e.text).toContain('free during the beta, until December 14, 2026');
    expect(e.text).toContain('$29/month per venue with a 30-day free trial');
    expect(e.text).toContain('Open Shakewise: https://www.shakewise.app');
    expect(e.html).toContain('href="https://www.shakewise.app"');
  });

  test('after the beta, the welcome email talks about the trial instead', () => {
    const e = renderWelcomeEmail('https://www.shakewise.app', Date.parse('2026-12-15T15:00:00Z'));
    expect(e.text).not.toContain('beta');
    expect(e.text).toContain('starts with a 30-day free trial');
  });

  test('feedback is shown as text, never as HTML', () => {
    const e = renderFeedbackEmail({ message: '<script>alert(1)</script> love it\nsecond line', email: 'a@b.co', context: 'Cocktails', signedIn: true });
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
    expect(e.subject).toBe('Shakewise feedback: <script>alert(1)</script> love it');
    expect(e.text).toContain('from a@b.co (on Cocktails)');
  });

  test('a Contact message says who it is from and is titled as a message', () => {
    const e = renderFeedbackEmail({ message: 'Can I get a demo for my team?\nWe have 3 bars.', email: 'jo@bar.co', context: 'Spirits', signedIn: false, kind: 'contact', name: 'Jo Rivera' });
    expect(e.subject).toBe('Shakewise contact from Jo Rivera: Can I get a demo for my team?');
    expect(e.html).toContain('New message');
    expect(e.text).toContain('New message from Jo Rivera · jo@bar.co (on Spirits)');
  });

  test('a message from Searwise\'s Contact form says so', () => {
    const e = renderFeedbackEmail({ message: 'Does it cost a whole kitchen?', email: 'chef@x.co', context: 'Inventory', signedIn: true, kind: 'contact', name: 'Lou', app: 'Searwise' });
    expect(e.subject).toBe('Searwise contact from Lou: Does it cost a whole kitchen?');
  });

  test('only a plausible reply address is kept', () => {
    expect(plausibleEmail(' mike@bar.com ')).toBe('mike@bar.com');
    expect(plausibleEmail('not an email')).toBeNull();
    expect(plausibleEmail('a@b')).toBeNull();
    expect(plausibleEmail(undefined)).toBeNull();
  });
});

test.describe('Searwise can post a Contact message here', () => {
  test('only the other app (and localhost in development) gets cross-site access, for POST', async () => {
    const { corsHeaders, fromSister } = await import('../../src/lib/server/sister-cors');
    const from = (origin: string) => new Request('https://www.shakewise.app/api/feedback', { method: 'POST', headers: { origin } });
    expect(fromSister(from('http://localhost:3100'))).toBe(true);
    expect(corsHeaders(from('http://localhost:3100'), 'POST, OPTIONS')).toMatchObject({
      'Access-Control-Allow-Origin': 'http://localhost:3100',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    });
    expect(fromSister(from('https://evil.example'))).toBe(false);
    expect(corsHeaders(from('https://evil.example'), 'POST, OPTIONS')).toEqual({});
    expect(fromSister(new Request('https://www.shakewise.app/api/feedback', { method: 'POST' }))).toBe(false);
  });
});
