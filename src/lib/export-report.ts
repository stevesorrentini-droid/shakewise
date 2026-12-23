/**
 * What goes into an exported file, before it's an Excel sheet or a PDF: a title, a short summary,
 * and titled tables with typed columns. Both file writers read the same report, so the Excel file
 * and the PDF always hold the same numbers. Pure functions, unit-tested.
 */
import type { SavedCocktail } from './cocktails';
import type { InventoryTotals } from './combined-report';
import {
  batchOnHand,
  batchValue,
  countValue,
  expectedUsage,
  INVENTORY_CATEGORY_LABEL,
  onHand,
  orderList,
  summarizeVariance,
  usageBetween,
  variance,
  countsLooseUnits,
  type InventoryCount,
} from './inventory';
import { MENU_LISTS, listOf, summarize, type MenuLine, type MenuList } from './menu-check';
import { STATUS_TEXT } from './menu-report';
import type { PriceItem } from './price-list';
import { priceOf } from './pass';
import { entriesBetween, wasteAmountText, wasteBetween, wasteReasonLabel, wasteValue, type WasteEntry } from './waste';

/** How a column's numbers are shown: money as $1,234.50, percents as 20.5%, units to 2 places. */
export type ColumnKind = 'text' | 'money' | 'percent' | 'units' | 'count';

export interface ReportColumn {
  header: string;
  kind: ColumnKind;
  /** Approximate width in characters (Excel). */
  width: number;
}

export type ReportCell = string | number | null;

/** A bold heading row across the table, e.g. "Spirits · Bourbon", that starts a group. */
export interface ReportHeading {
  heading: string;
}

/** A bold row that closes a group, e.g. "Spirits · Bourbon total" with the group's $. */
export interface ReportSubtotal {
  subtotal: ReportCell[];
}

export type ReportRow = ReportCell[] | ReportHeading | ReportSubtotal;

export const isHeading = (row: ReportRow): row is ReportHeading => !Array.isArray(row) && 'heading' in row;
export const isSubtotal = (row: ReportRow): row is ReportSubtotal => !Array.isArray(row) && 'subtotal' in row;

export interface ReportSection {
  /** Also the Excel sheet name (31 characters at most). */
  title: string;
  /** One line under the title, e.g. the period a variance covers. */
  note?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** A bold last row, e.g. totals. */
  total?: ReportCell[];
  /** Said instead of an empty table. */
  empty?: string;
}

export interface Report {
  /** Whose report: shown on top of the Summary sheet and the PDF. Default Shakewise. */
  brand?: string;
  /** The web address in the PDF's footer. Default shakewise.app. */
  site?: string;
  title: string;
  subtitle: string;
  /** Without the extension. */
  fileName: string;
  /** Label and value pairs shown at the top (and on the Summary sheet). */
  summary: [string, string][];
  sections: ReportSection[];
}

export const col = (header: string, kind: ColumnKind, width = kind === 'text' ? 16 : 12): ReportColumn => ({ header, kind, width });

export const round = (n: number, places = 4) => Math.round(n * 10 ** places) / 10 ** places;
export const usd = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (f: number) => `${(f * 100).toFixed(1)}%`;

/** yyyy-mm-dd in the browser's time zone, for file names. */
export function fileDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function longDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

const unitWord = (format: PriceItem['format']) => (format === 'keg' ? 'keg' : format === 'case' ? 'case' : 'bottle');

function sizeText(l: { format: PriceItem['format']; sizeMl: number; unitsPerCase: number | null }): string {
  if (l.format === 'keg') return 'keg';
  if (l.format === 'case') return `${l.unitsPerCase ?? '?'} × ${Math.round(l.sizeMl)} ml`;
  return `${Math.round(l.sizeMl)} ml`;
}

const CATEGORY_ORDER = ['spirit', 'wine', 'sake', 'beer'];
const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/**
 * The count, grouped the way a bar is shelved: spirits, wine, sake, beer; within each, by type
 * (Bourbon, Gin, Tequila…) A to Z, with bottles that have no type last; within a type, by name A to Z.
 * Types match without caring about capitals ("bourbon" and "Bourbon" are one group).
 */
export function groupByType<T extends { category: string; type: string; name: string }>(lines: T[]): { heading: string; lines: T[] }[] {
  const groups = new Map<string, { category: string; type: string; lines: T[] }>();
  for (const line of lines) {
    const type = line.type.trim();
    const key = `${line.category}|${type.toLowerCase()}`;
    const group = groups.get(key) ?? { category: line.category, type, lines: [] };
    group.lines.push(line);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
        Number(a.type === '') - Number(b.type === '') ||
        byText(a.type, b.type),
    )
    .map((g) => ({
      heading: `${INVENTORY_CATEGORY_LABEL[g.category as keyof typeof INVENTORY_CATEGORY_LABEL]} · ${g.type || 'No type'}`,
      lines: [...g.lines].sort((a, b) => byText(a.name, b.name)),
    }));
}

/** The headline numbers of one count, for the bar and kitchen file (combined-report.ts). */
export function inventoryTotals(
  count: InventoryCount,
  previous: InventoryCount | null,
  items: PriceItem[],
  cocktails: SavedCocktail[],
  waste: WasteEntry[] = [],
): InventoryTotals {
  const parById = new Map(items.map((i) => [i.id, i.par ?? null]));
  const orders = orderList(count.lines, parById);
  const totals: InventoryTotals = {
    countedAt: count.countedAt,
    previousAt: previous?.countedAt ?? null,
    onHand: round(countValue(count.lines, count.batches).total, 2),
    toOrder: round(orders.reduce((s, o) => s + o.order * o.cost, 0), 2),
    orderItems: orders.length,
    used: null,
    explained: null,
    unaccounted: null,
  };
  if (previous) {
    const usage = usageBetween(previous, count);
    const wasted = wasteBetween(waste, previous.countedAt, count.countedAt);
    const gaps = variance(usage, expectedUsage(count.sales, cocktails, items), wasted).filter((r) => r.used !== 0 || r.expected !== 0 || r.wasted !== 0);
    const sums = summarizeVariance(gaps, new Map(count.lines.map((l) => [l.itemId, l.cost])));
    totals.used = round(sums.usedValue, 2);
    if (count.sales.some((s) => s.sold > 0)) {
      totals.explained = round(sums.expectedValue, 2);
      totals.unaccounted = round(sums.gapValue, 2);
    }
  }
  return totals;
}

/** Everything in one count: the count itself, value, order list, and (with an earlier count) usage and variance. */
export function inventoryReport(
  count: InventoryCount,
  previous: InventoryCount | null,
  items: PriceItem[],
  cocktails: SavedCocktail[],
  venue = '',
  /** The venue's waste log; what was logged in this count's period is taken out of the gap. */
  waste: WasteEntry[] = [],
): Report {
  const value = countValue(count.lines, count.batches);
  const bottlesValue = value.total - value.batches;
  const batches = (count.batches ?? []).filter((b) => batchOnHand(b) > 0);
  const parById = new Map(items.map((i) => [i.id, i.par ?? null]));
  const orders = orderList(count.lines, parById);
  const orderTotal = orders.reduce((s, o) => s + o.order * o.cost, 0);

  const groups = groupByType(count.lines);

  const sections: ReportSection[] = [
    {
      title: 'Count',
      columns: [
        col('Bottle', 'text', 28),
        col('Category', 'text', 10),
        col('Type', 'text', 12),
        col('Size', 'text', 14),
        col('Full', 'count', 7),
        col('Open / loose', 'units', 11),
        col('On hand', 'units', 9),
        col('Unit', 'text', 8),
        col('Cost each', 'money', 11),
        col('Value', 'money', 11),
        col('Par', 'units', 7),
        col('Received', 'units', 9),
      ],
      rows: groups.flatMap(({ heading, lines }): ReportRow[] => [
        { heading },
        ...lines.map((l): ReportCell[] => [
          l.name,
          INVENTORY_CATEGORY_LABEL[l.category],
          l.type || null,
          sizeText(l),
          l.full,
          countsLooseUnits(l) ? l.partial : round(l.partial, 1),
          onHand(l),
          unitWord(l.format),
          l.cost,
          round(onHand(l) * l.cost, 2),
          parById.get(l.itemId) ?? null,
          l.received || null,
        ]),
        // Each group's own $ total, so a page of bourbons ends with what they're worth.
        { subtotal: [`${heading} total`, null, null, null, null, null, null, null, null, round(lines.reduce((sum, l) => sum + onHand(l) * l.cost, 0), 2), null, null] },
      ]),
      total: ['Total', null, null, null, null, null, null, null, null, round(bottlesValue, 2), null, null],
      empty: 'Nothing was counted.',
    },
    ...(batches.length
      ? [
          {
            title: 'Batches',
            note: 'Syrups, infusions and batched cocktails, in whole batches plus tenths, at what a batch costs to make.',
            columns: [
              col('Batch', 'text', 28),
              col('Detail', 'text', 22),
              col('Full', 'count', 7),
              col('Open', 'units', 7),
              col('On hand', 'units', 9),
              col('Cost each', 'money', 11),
              col('Value', 'money', 11),
            ],
            rows: batches.map((b): ReportCell[] => [b.name, b.detail || null, b.full, round(b.partial, 1), batchOnHand(b), b.cost || null, round(batchValue(b), 2)]),
            total: ['Total', null, null, null, null, null, round(value.batches, 2)],
          } satisfies ReportSection,
        ]
      : []),
    {
      title: 'Value by category',
      columns: [col('Category', 'text', 14), col('Items', 'count', 8), col('Value', 'money', 14)],
      rows: [
        ...value.byCategory.map((c): ReportCell[] => [INVENTORY_CATEGORY_LABEL[c.category], c.items, round(c.value, 2)]),
        ...(batches.length ? [['Batches', batches.length, round(value.batches, 2)] as ReportCell[]] : []),
      ],
      total: ['Total', count.lines.length + batches.length, round(value.total, 2)],
    },
    {
      title: 'Order list',
      note: orders.length ? 'Whole bottles, kegs or cases to get back to par, at current prices.' : undefined,
      columns: [col('Bottle', 'text', 28), col('On hand', 'units', 9), col('Par', 'units', 7), col('Order', 'count', 7), col('Unit', 'text', 8), col('Est. cost', 'money', 12)],
      rows: orders.map((o) => [o.name, o.onHand, o.par, o.order, unitWord(o.format) + (o.order === 1 ? '' : 's'), round(o.order * o.cost, 2)]),
      total: orders.length ? ['Total', null, null, null, null, round(orderTotal, 2)] : undefined,
      empty: [...parById.values()].some((p) => p) ? 'Everything is at or above par.' : 'No pars set yet.',
    },
  ];

  const summary: [string, string][] = [
    ['Count date', longDate(count.countedAt)],
    ['On hand', usd(value.total)],
    ['Items counted', String(count.lines.length)],
    ...(batches.length ? [['Batches', `${batches.length} on hand, ${usd(value.batches)}`] as [string, string]] : []),
    ['Order list', orders.length ? `${orders.length} items, about ${usd(orderTotal)}` : 'Nothing below par'],
  ];
  if (count.note) summary.splice(1, 0, ['Note', count.note]);

  if (previous) {
    const usage = usageBetween(previous, count);
    const expected = expectedUsage(count.sales, cocktails, items);
    const periodWaste = entriesBetween(waste, previous.countedAt, count.countedAt);
    const gaps = variance(usage, expected, wasteBetween(periodWaste, previous.countedAt, count.countedAt)).filter(
      (r) => r.used !== 0 || r.expected !== 0 || r.wasted !== 0,
    );
    const hasWaste = periodWaste.length > 0;
    const usageById = new Map(usage.map((u) => [u.itemId, u]));
    const costById = new Map(count.lines.map((l) => [l.itemId, l.cost]));
    const totals = summarizeVariance(gaps, costById);
    const formatById = new Map(count.lines.map((l) => [l.itemId, l.format]));
    // Waste columns only when something was logged in the period.
    const w = <T,>(cells: T[]): T[] => (hasWaste ? cells : []);
    sections.push({
      title: 'Usage and variance',
      note: `Since ${longDate(previous.countedAt)}. Used = last count + received − this count${
        usage.some((u) => u.startInBatches > 0 || u.endInBatches > 0) ? ' (liquor in counted batches is in Start and End)' : ''
      }. A positive gap is product that went out without a sale${hasWaste ? ' or a logged waste' : ''}.`,
      columns: [
        col('Bottle', 'text', 28),
        col('Start', 'units', 8),
        col('Received', 'units', 9),
        col('End', 'units', 8),
        col('Used', 'units', 8),
        col('Sales explain', 'units', 12),
        ...w([col('Waste', 'units', 8)]),
        col('Gap', 'units', 8),
        col('Unit', 'text', 8),
        col('Used $', 'money', 11),
        col('Sales explain $', 'money', 14),
        ...w([col('Waste $', 'money', 10)]),
        col('Gap $', 'money', 11),
        col('Gap %', 'percent', 8),
      ],
      rows: gaps.map((g) => {
        const u = usageById.get(g.itemId)!;
        const cost = costById.get(g.itemId) ?? 0;
        return [
          g.name,
          u.start,
          u.received,
          u.end,
          g.used,
          round(g.expected),
          ...w<ReportCell>([g.wasted]),
          g.gap,
          unitWord(formatById.get(g.itemId) ?? 'bottle'),
          round(g.used * cost, 2),
          round(g.expected * cost, 2),
          ...w<ReportCell>([round(g.wasted * cost, 2)]),
          round(g.gapValue, 2),
          g.gapPct,
        ];
      }),
      total: [
        'Total',
        null,
        null,
        null,
        null,
        null,
        ...w<ReportCell>([null]),
        null,
        null,
        round(totals.usedValue, 2),
        round(totals.expectedValue, 2),
        ...w<ReportCell>([round(totals.wastedValue, 2)]),
        round(totals.gapValue, 2),
        null,
      ],
      empty: 'Nothing was used between the two counts.',
    });
    if (hasWaste) {
      const itemById = new Map(items.map((i) => [i.id, i]));
      const wasteTotal = round(periodWaste.reduce((sum, e) => sum + wasteValue(e), 0), 2);
      sections.push({
        title: 'Waste log',
        note: 'Logged on the Waste log between the two counts, at each bottle’s cost when logged. Taken out of the gap above.',
        columns: [col('Date', 'text', 14), col('Bottle', 'text', 28), col('Amount', 'text', 12), col('Reason', 'text', 16), col('Note', 'text', 28), col('Cost $', 'money', 11)],
        rows: [...periodWaste]
          .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
          .map((e) => [longDate(e.loggedAt), e.name, wasteAmountText(e.amount, itemById.get(e.itemId)), wasteReasonLabel(e.reason), e.note || null, wasteValue(e)]),
        total: ['Total', null, null, null, null, wasteTotal],
      });
    }
    const cocktailById = new Map(cocktails.map((c) => [c.id, c]));
    const itemById = new Map(items.map((i) => [i.id, i]));
    const sold = count.sales.map((s) => {
      const price = priceOf(s.key, cocktailById, itemById);
      return { ...s, price, value: price === null ? null : round(s.sold * price, 2) };
    });
    const salesValue = sold.reduce((sum, s) => sum + (s.value ?? 0), 0);
    sections.push({
      title: 'Drinks sold',
      note: count.sales.length
        ? sold.some((s) => s.price === null)
          ? 'Drinks with no sell or menu price show no $ (add one on Menu check-up).'
          : undefined
        : 'No drinks sold entered, so all use shows as a gap.',
      columns: [col('Drink', 'text', 30), col('Sold', 'count', 8), col('Price each', 'money', 11), col('Sales $', 'money', 12)],
      rows: sold.map((s) => [s.name, s.sold, s.price, s.value]),
      total: sold.length ? ['Total', sold.reduce((sum, s) => sum + s.sold, 0), null, round(salesValue, 2)] : undefined,
    });
    if (salesValue > 0) summary.push(['Sales', usd(salesValue)]);
    summary.push(
      ['Used since last count', usd(totals.usedValue)],
      ['Sales explain', usd(totals.expectedValue)],
      ...(hasWaste ? [['Waste logged', usd(totals.wastedValue)] as [string, string]] : []),
      ['Unaccounted', `${usd(totals.gapValue)}${totals.usedValue > 0 ? ` (${pct(Math.max(0, totals.gapValue) / totals.usedValue)} of use)` : ''}`],
    );
  }

  return {
    title: 'Inventory',
    subtitle: [venue, longDate(count.countedAt)].filter(Boolean).join(' · '),
    fileName: `shakewise-inventory-${fileDate(count.countedAt)}`,
    summary,
    sections,
  };
}

const KIND_LABEL: Record<MenuLine['kind'], string> = { spirit: 'Spirit', wine: 'Wine', sake: 'Sake', beer: 'Beer', cocktail: 'Cocktail' };

/** The Menu check-up as it is on screen: every drink, worst cost % first. */
const MENU_COLUMNS = [
  col('Drink', 'text', 28),
  col('Kind', 'text', 9),
  col('Detail', 'text', 26),
  col('Cost', 'money', 9),
  col('Menu price', 'money', 11),
  col('Cost %', 'percent', 8),
  col('Target', 'percent', 8),
  col('Status', 'text', 16),
  col('Suggested', 'money', 11),
  col('Gain per sale', 'money', 12),
];

/** One table of drinks, worst cost % first, with a Total. */
function menuSection(title: string, lines: MenuLine[], note?: string): ReportSection {
  const s = summarize(lines);
  return {
    title,
    ...(note ? { note } : {}),
    columns: MENU_COLUMNS,
    rows: lines.map((l) => [
      l.name,
      KIND_LABEL[l.kind],
      l.detail || null,
      l.cost === null ? null : round(l.cost, 2),
      l.menuPrice,
      l.pct,
      l.target,
      STATUS_TEXT[l.status],
      l.status === 'over' || l.status === 'no_price' ? l.suggested : null,
      l.status === 'over' ? (l.gain ?? null) : null,
    ]),
    total: lines.length ? ['Total', `${lines.length} drink${lines.length === 1 ? '' : 's'}`, null, null, null, null, null, `${s.over} over target`, null, round(s.gainPerRound, 2)] : undefined,
    empty: 'Nothing on the menu yet.',
  };
}

const ROUND_UP_NOTE = 'Suggested prices round up to the next $0.25 so a drink never lands over target.';

/**
 * Menu check-up as a report. The full menu comes out the way a menu reads: signature cocktails,
 * other cocktails, spirits, the wine list, the beer list and N/A, each with its own total.
 * One list (the wine list, say) is that list alone.
 */
export function menuReport(lines: MenuLine[], today = new Date(), venue = '', list: MenuList = 'full'): Report {
  const s = summarize(lines);
  const label = MENU_LISTS.find((m) => m.key === list)?.label ?? 'Full menu';
  const groups: [string, MenuLine[]][] =
    list === 'full'
      ? ([
          ['Signature cocktails', lines.filter((l) => listOf(l) === 'signature')],
          ['Cocktails', lines.filter((l) => l.source === 'cocktail' && listOf(l) === undefined)],
          ['Spirits', lines.filter((l) => l.source === 'price_list' && listOf(l) === undefined)],
          ['Wine list', lines.filter((l) => listOf(l) === 'wine')],
          ['Beer list', lines.filter((l) => listOf(l) === 'beer')],
          ['N/A', lines.filter((l) => listOf(l) === 'na')],
        ] as [string, MenuLine[]][]).filter(([, these]) => these.length > 0)
      : [[label, lines]];
  return {
    title: list === 'full' ? 'Menu check-up' : `Menu check-up · ${label}`,
    subtitle: [venue, longDate(today)].filter(Boolean).join(' · '),
    fileName: `shakewise-menu-${list === 'full' ? '' : `${list}-`}${fileDate(today)}`,
    summary: [
      ['Drinks', String(lines.length)],
      ['Over target', `${s.over} of ${s.checked} priced`],
      ['Overall cost %', s.overallPct === null ? '—' : pct(s.overallPct)],
      ['Needs a price', String(s.needsPrice)],
      ['Repricing adds', `${usd(s.gainPerRound)} per round`],
    ],
    sections: groups.length
      ? groups.map(([title, these], i) => menuSection(title, these, i === 0 ? ROUND_UP_NOTE : undefined))
      : [menuSection(list === 'full' ? 'Menu' : label, [], ROUND_UP_NOTE)],
  };
}
