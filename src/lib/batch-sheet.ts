/**
 * Batch sheets for the team: how to make a cocktail's batch (every amount in ml and oz, the water,
 * numbered steps) and how to serve it. No costs or prices on it, like the spec sheet. The card is
 * plain data so it's unit-tested; the PDF is drawn from it in the browser when someone downloads.
 */
import { jsPDF } from 'jspdf';
import { CONTAINERS, containerLabel, formatMl, formatOz, type BatchPlan, type BatchResult } from './batch-plan';
import { cleanSpec, type SavedCocktail } from './cocktails';
import { pdfText } from './export-files';
import { amountText } from './spec-sheet';

export interface BatchCard {
  name: string;
  /** "Makes 12 drinks", "1 L bottle", "20% water", "Pour 2.75 oz (82 ml)". */
  summary: string[];
  /** Glass, ice and garnish from the cocktail's spec, when filled in. */
  serve: [string, string][];
  /** [amount, what]: ["721 ml (24.25 oz)", "Buffalo Trace"]. Water last. */
  ingredients: [string, string][];
  steps: string[];
}

const both = (ml: number) => `${formatMl(ml)} (${formatOz(ml)})`;

/** Whole drinks, or 10 and a bit; within 5% of a whole drink counts as one (the last pour is a splash short). */
export function drinksWord(n: number): string {
  const whole = Math.floor(n + 0.05);
  return `${whole} drink${whole === 1 ? '' : 's'}`;
}

/** "1 orange peel" style list of what's added per drink, joined for a sentence. */
function joinWords(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function batchCard(cocktail: SavedCocktail, plan: BatchPlan, result: BatchResult): BatchCard {
  const name = cocktail.name.trim() || 'Untitled cocktail';
  const spec = cleanSpec(cocktail.spec);
  const water = result.waterMl > 0;
  const container = plan.target === 'container' ? containerLabel(plan.containerMl) : null;
  const known = plan.target === 'container' ? CONTAINERS.find((c) => Math.abs(c.ml - plan.containerMl) < 0.5) : undefined;
  const atService = result.atService.map((a) => [amountText({ quantity: a.quantity, unit: a.unit }), a.name].filter(Boolean).join(' '));
  const pour = `${formatOz(result.pourMl)} (${Math.round(result.pourMl)} ml)`;

  const steps = [
    known
      ? `Use a clean ${known.label}${known.label.endsWith('bottle') ? '' : ' container'}.`
      : `Use a clean container that holds at least ${formatMl(result.totalMl)}.`,
    'Measure in each ingredient above with a jigger or measuring cup.',
    ...(water ? [`Add the water last: ${both(result.waterMl)}. It stands in for the ice melt from stirring or shaking.`] : []),
    'Close it and turn it gently a few times to mix.',
    `Label it: ${name} batch, today's date, your initials. Keep it in the fridge.`,
    water
      ? `To serve: pour ${pour} from the chilled batch into the glass${atService.length ? `, then add ${joinWords(atService)}` : ''}.`
      : `To serve: measure ${pour} into a mixing glass or tin${atService.length ? `, add ${joinWords(atService)}` : ''}, then stir or shake over ice as usual.`,
  ];

  return {
    name,
    summary: [
      `Makes ${drinksWord(result.drinks)}`,
      container ?? `${formatMl(result.totalMl)} in all`,
      water ? `${plan.dilutionPct}% water` : 'No water added',
      `Pour ${pour}`,
    ],
    serve: (
      [
        ['Glass', spec.glass],
        ['Ice', spec.ice],
        ['Garnish', spec.garnish],
      ] as [string, string][]
    )
      .map(([k, v]) => [k, v.trim()] as [string, string])
      .filter(([, v]) => v),
    ingredients: [
      ...result.lines.map((l) => [both(l.batchMl), l.name] as [string, string]),
      ...(water ? [[both(result.waterMl), 'Water (filtered)'] as [string, string]] : []),
    ],
    steps,
  };
}

const INK: [number, number, number] = [30, 27, 22];
const MUTED: [number, number, number] = [110, 102, 90];
const BRASS: [number, number, number] = [176, 141, 87];

/** The batch sheet PDF: one letter page per batch, large type for reading at the back bar. */
export function batchSheetPdfBytes(cards: BatchCard[], printedOn: Date = new Date()): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const margin = 54;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const amountWidth = 150;

  cards.forEach((card, i) => {
    if (i > 0) doc.addPage();
    let y = margin;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...BRASS);
    doc.text('SHAKEWISE · BATCH SHEET', margin, y - 18);
    doc.setTextColor(...MUTED);
    doc.text(pdfText(printedOn.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })), margin + width, y - 18, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(24);
    doc.setTextColor(...INK);
    doc.text(pdfText(`${card.name} batch`), margin, y + 18);
    y += 36;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(...MUTED);
    for (const line of doc.splitTextToSize(pdfText(card.summary.join('   ·   ')), width) as string[]) {
      doc.text(line, margin, y + 10);
      y += 17;
    }
    if (card.serve.length) {
      for (const line of doc.splitTextToSize(pdfText(card.serve.map(([k, v]) => `${k}: ${v}`).join('   ·   ')), width) as string[]) {
        doc.text(line, margin, y + 10);
        y += 17;
      }
    }
    y += 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...BRASS);
    doc.text('IN THE BATCH', margin, y + 8);
    y += 20;
    for (const [amount, what] of card.ingredients) {
      const whatLines = doc.splitTextToSize(pdfText(what), width - amountWidth) as string[];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...INK);
      doc.text(pdfText(amount), margin, y + 12);
      doc.setFont('helvetica', 'normal');
      doc.text(whatLines, margin + amountWidth, y + 12);
      y += 20 * whatLines.length + 2;
      doc.setDrawColor(230, 224, 212);
      doc.line(margin, y, margin + width, y);
      y += 4;
    }
    y += 18;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...BRASS);
    doc.text('STEPS', margin, y + 8);
    y += 20;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(...INK);
    card.steps.forEach((step, n) => {
      const lines = doc.splitTextToSize(pdfText(step), width - 22) as string[];
      doc.text(`${n + 1}.`, margin, y + 10);
      doc.text(lines, margin + 22, y + 10);
      y += 17 * lines.length + 6;
    });
  });
  return doc.output('arraybuffer');
}

/** "old-fashioned-batch" or "shakewise-batch-sheets". */
export function batchFileName(cards: BatchCard[]): string {
  if (cards.length !== 1) return 'shakewise-batch-sheets';
  const slug = cards[0].name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug || 'cocktail'}-batch`;
}
