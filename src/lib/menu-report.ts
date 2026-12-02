/**
 * The Menu check-up report, sent by email. Pure functions (no React, no network) so the
 * checks and the email are unit-tested on their own.
 *
 * The browser sends each line's name, cost, menu price and target; the server works out the
 * cost %, status and fix again with the same math as the screen, and only ever emails the
 * signed-in person's own address.
 */
import { finish, sortLines, summarize, type MenuLine, type MenuSummary } from './menu-check';
import { formatMoney, formatPct, isValidTarget, type Category } from './costing';

export const MAX_REPORT_LINES = 300;
const KINDS: readonly Category[] = ['spirit', 'wine', 'sake', 'beer', 'cocktail'] as Category[];

/** What the browser sends for one line. */
export interface ReportLineInput {
  name: string;
  detail: string;
  kind: Category;
  cost: number | null;
  menuPrice: number | null;
  target: number;
}

export function reportInput(lines: MenuLine[]): ReportLineInput[] {
  return lines.map(({ name, detail, kind, cost, menuPrice, target }) => ({ name, detail, kind, cost, menuPrice, target }));
}

const money = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000 ? Math.round(v * 10000) / 10000 : null;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Checks what the browser sent and redoes the math. Returns the lines, or why the request is refused. */
export function readReportRequest(body: unknown): { lines: MenuLine[] } | { error: string } {
  const raw = (body as { lines?: unknown })?.lines;
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'There’s nothing on the menu to report yet.' };
  if (raw.length > MAX_REPORT_LINES) return { error: `That’s over ${MAX_REPORT_LINES} drinks. Filter the menu and try again.` };
  const lines: MenuLine[] = [];
  raw.forEach((r: Record<string, unknown>, i) => {
    const name = text(r?.name, 120);
    if (!name) return;
    const kind = KINDS.includes(r.kind as Category) ? (r.kind as Category) : 'cocktail';
    const target = typeof r.target === 'number' && isValidTarget(r.target) ? r.target : 0.2;
    lines.push(
      finish({
        key: `line:${i}`,
        source: kind === 'cocktail' ? 'cocktail' : 'price_list',
        id: String(i),
        kind,
        name,
        detail: text(r.detail, 120),
        cost: money(r.cost),
        menuPrice: money(r.menuPrice),
        target,
      }),
    );
  });
  if (lines.length === 0) return { error: 'There’s nothing on the menu to report yet.' };
  return { lines: sortLines(lines) };
}

/** Keeps anything typed into a drink name from becoming HTML in the email. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export const STATUS_TEXT: Record<MenuLine['status'], string> = {
  over: 'Over target',
  on: 'On target',
  no_price: 'Needs a menu price',
  no_cost: 'Needs a cost',
};

function fixText(l: MenuLine): string {
  if (l.status === 'over' && l.suggested !== null) return `Charge ${formatMoney(l.suggested)} (+${formatMoney(l.gain ?? 0)})`;
  if (l.status === 'no_price' && l.suggested !== null) return `Charge at least ${formatMoney(l.suggested)}`;
  return '';
}

export interface ReportEmail {
  subject: string;
  html: string;
  text: string;
}

/** The email: the four numbers from the top of the screen, then every drink, worst cost % first. */
export function renderReportEmail(lines: MenuLine[], siteUrl: string): ReportEmail {
  const s: MenuSummary = summarize(lines);
  const subject =
    s.over > 0
      ? `Your menu check-up: ${s.over} drink${s.over === 1 ? '' : 's'} over target`
      : s.checked > 0
        ? 'Your menu check-up: every priced drink is on target'
        : 'Your menu check-up';
  const overall = s.overallPct === null ? '—' : formatPct(s.overallPct);
  const stats: [string, string][] = [
    ['Over target', `${s.over} of ${s.checked}`],
    ['Overall cost %', overall],
    ['Needs a price', String(s.needsPrice)],
    ['Repricing adds', `+${formatMoney(s.gainPerRound)} per round`],
  ];
  const cell = 'padding:8px 10px;border-bottom:1px solid #e7e1d6;font-size:14px;vertical-align:top;';
  const rows = lines
    .map((l) => {
      const color = l.status === 'over' ? '#a3341f' : l.status === 'on' ? '#2f6b3a' : '#8a6a1f';
      return `<tr>
<td style="${cell}"><strong>${escapeHtml(l.name)}</strong><br><span style="color:#7a7266;font-size:12px;">${escapeHtml(l.detail)}</span></td>
<td style="${cell}text-align:right;">${l.cost === null ? '—' : formatMoney(l.cost)}</td>
<td style="${cell}text-align:right;">${l.menuPrice === null ? '—' : formatMoney(l.menuPrice)}</td>
<td style="${cell}text-align:right;">${l.pct === null ? '—' : formatPct(l.pct)}<br><span style="color:#7a7266;font-size:12px;">target ${formatPct(l.target)}</span></td>
<td style="${cell}color:${color};">${STATUS_TEXT[l.status]}<br><span style="font-size:12px;">${escapeHtml(fixText(l))}</span></td>
</tr>`;
    })
    .join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f6f2ea;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1a16;">
<div style="max-width:720px;margin:0 auto;padding:28px 18px;">
<p style="margin:0;font-size:12px;letter-spacing:3px;color:#9a7b3f;">SHAKEWISE</p>
<h1 style="margin:6px 0 4px;font-family:Georgia,serif;font-weight:600;font-size:28px;">Menu check-up</h1>
<p style="margin:0 0 18px;color:#5f584e;font-size:14px;">Every drink on your menu, worst cost % first.</p>
<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:18px;"><tr>
${stats.map(([k, v]) => `<td style="padding:10px;background:#fff;border:1px solid #e7e1d6;"><div style="font-size:11px;color:#7a7266;text-transform:uppercase;letter-spacing:1px;">${k}</div><div style="font-size:18px;margin-top:2px;">${v}</div></td>`).join('')}
</tr></table>
<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e7e1d6;">
<tr style="background:#efe8db;"><th style="${cell}text-align:left;">Drink</th><th style="${cell}text-align:right;">Cost</th><th style="${cell}text-align:right;">Menu price</th><th style="${cell}text-align:right;">Cost %</th><th style="${cell}text-align:left;">Status</th></tr>
${rows}
</table>
<p style="margin:20px 0 0;font-size:14px;"><a href="${escapeHtml(siteUrl)}" style="color:#9a7b3f;">Open Shakewise</a> to change prices and run it again.</p>
<p style="margin:8px 0 0;font-size:12px;color:#7a7266;">Suggested prices are rounded up to the next $0.25 so a drink never lands over target. You got this because you asked for it at ${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}.</p>
</div></body></html>`;
  const textBody = [
    'Menu check-up (Shakewise)',
    '',
    ...stats.map(([k, v]) => `${k}: ${v}`),
    '',
    ...lines.map(
      (l) =>
        `${l.name}: cost ${l.cost === null ? '—' : formatMoney(l.cost)}, menu ${l.menuPrice === null ? '—' : formatMoney(l.menuPrice)}, ` +
        `${l.pct === null ? '—' : formatPct(l.pct)} (target ${formatPct(l.target)}), ${STATUS_TEXT[l.status]}${fixText(l) ? `. ${fixText(l)}` : ''}`,
    ),
    '',
    `Open Shakewise: ${siteUrl}`,
  ].join('\n');
  return { subject, html, text: textBody };
}
