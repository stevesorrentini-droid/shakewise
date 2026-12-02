/**
 * Staff spec sheets: each cocktail as a recipe card (amounts, glass, ice, method, garnish, steps)
 * with no costs or prices on it, for the bar and for training. The card is plain data so it's
 * unit-tested; the PDF is drawn from it in the browser when someone downloads.
 */
import { jsPDF } from 'jspdf';
import { cleanSpec, type IngredientRow, type SavedCocktail } from './cocktails';
import { pdfText } from './export-files';

export interface SpecCard {
  name: string;
  /** Only the parts filled in, e.g. [["Glass", "Rocks"], ["Method", "Stirred"]]. */
  details: [string, string][];
  /** "2 oz Buffalo Trace", "2 dashes Angostura bitters". */
  ingredients: string[];
  steps: string[];
}

/** "2 oz", "15 ml", "1 dash", "2 dashes", or just the number for "each" ("1 Luxardo cherry"). */
export function amountText(row: Pick<IngredientRow, 'quantity' | 'unit'>): string {
  const q = row.quantity.trim();
  if (!q) return '';
  if (row.unit === 'each') return q;
  if (row.unit === 'dash') return `${q} ${q === '1' ? 'dash' : 'dashes'}`;
  return `${q} ${row.unit}`;
}

export function specCard(c: SavedCocktail): SpecCard {
  const spec = cleanSpec(c.spec);
  // A house-made recipe is a prep sheet: how much it makes, then the steps.
  const details: [string, string][] = (
    c.batch
      ? ([['Makes', [c.batch.yieldAmount.trim(), c.batch.yieldUnit].join(' ')]] as [string, string][]).filter(() => c.batch?.yieldAmount.trim())
      : ([
          ['Glass', spec.glass],
          ['Ice', spec.ice],
          ['Method', spec.method],
          ['Garnish', spec.garnish],
        ] as [string, string][])
  )
    .map(([label, value]) => [label, value.trim()] as [string, string])
    .filter(([, value]) => value);
  return {
    name: c.name.trim() || 'Untitled cocktail',
    details,
    ingredients: c.rows
      .filter((r) => r.name.trim())
      .map((r) => [amountText(r), r.name.trim()].filter(Boolean).join(' ')),
    steps: spec.steps
      .split(/\r?\n/)
      .map((s) => s.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim())
      .filter(Boolean),
  };
}

const INK: [number, number, number] = [30, 27, 22];
const MUTED: [number, number, number] = [110, 102, 90];
const BRASS: [number, number, number] = [176, 141, 87];

/** The spec sheet PDF: one card after another on letter pages, a card never split across pages. */
export function specSheetPdfBytes(cards: SpecCard[], printedOn: Date = new Date()): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const margin = 48;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const bottom = doc.internal.pageSize.getHeight() - margin;
  const lineHeight = 15;
  let y = margin;

  const header = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...BRASS);
    doc.text('SHAKEWISE · SPEC SHEET', margin, margin - 16);
    doc.setTextColor(...MUTED);
    doc.text(pdfText(printedOn.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })), margin + width, margin - 16, {
      align: 'right',
    });
  };
  header();

  for (const card of cards) {
    doc.setFontSize(10);
    const detailLines = card.details.length
      ? (doc.splitTextToSize(pdfText(card.details.map(([k, v]) => `${k}: ${v}`).join('   ·   ')), width) as string[])
      : [];
    const ingredientLines = card.ingredients.flatMap((i) => doc.splitTextToSize(pdfText(`•  ${i}`), width - 12) as string[]);
    const stepLines = card.steps.flatMap((s, n) => doc.splitTextToSize(pdfText(`${n + 1}.  ${s}`), width - 12) as string[]);
    const height =
      26 + detailLines.length * lineHeight + 8 + 14 + Math.max(1, ingredientLines.length) * lineHeight + (stepLines.length ? 22 + stepLines.length * lineHeight : 0) + 26;
    if (y + height > bottom && y > margin) {
      doc.addPage();
      header();
      y = margin;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    doc.text(pdfText(card.name), margin, y + 14);
    y += 26;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...MUTED);
    for (const line of detailLines) {
      doc.text(line, margin, y + 10);
      y += lineHeight;
    }
    y += 8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...BRASS);
    doc.text('INGREDIENTS', margin, y + 8);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    if (ingredientLines.length === 0) {
      doc.setTextColor(...MUTED);
      doc.text('No ingredients yet.', margin + 12, y + 10);
      y += lineHeight;
    }
    for (const line of ingredientLines) {
      doc.text(line, margin + 12, y + 10);
      y += lineHeight;
    }

    if (stepLines.length) {
      y += 8;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...BRASS);
      doc.text('METHOD', margin, y + 8);
      y += 14;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(...INK);
      for (const line of stepLines) {
        doc.text(line, margin + 12, y + 10);
        y += lineHeight;
      }
    }

    y += 12;
    doc.setDrawColor(220, 212, 198);
    doc.line(margin, y, margin + width, y);
    y += 14;
  }
  return doc.output('arraybuffer');
}

/** "house-old-fashioned-spec" or "spec-sheets". */
export function specFileName(cards: SpecCard[]): string {
  if (cards.length !== 1) return 'shakewise-spec-sheets';
  const slug = cards[0].name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'cocktail'}-spec`;
}
