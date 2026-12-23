/**
 * A blank count sheet to print and fill in by hand: every bottle on the price list, grouped like the
 * count screen (Spirits, Wine, Sake, Beer, then Batches), with empty boxes for Full and Open. No costs
 * on it, so it can go to anyone counting. The sheet is plain data so it's unit-tested; the PDF is drawn
 * from it in the browser when someone downloads.
 */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { INVENTORY_CATEGORY_LABEL, type BatchCountLine } from './inventory';
import type { PriceItem } from './price-list';
import { pdfText } from './export-files';

export interface PrintRow {
  name: string;
  /** "Bourbon · 750 ml", "case of 24 x 355 ml". */
  detail: string;
  /** How the open one is written down: tenths of a bottle, keg or batch, or loose cans for a case. */
  open: 'tenths' | 'loose';
  /** Par, when one is set, as a reminder of what should be on hand. */
  par: string;
}

export interface PrintSection {
  heading: string;
  rows: PrintRow[];
}

export interface PrintableCount {
  venue: string;
  sections: PrintSection[];
  rows: number;
}

function sizeText(item: Pick<PriceItem, 'format' | 'size_ml' | 'units_per_case'>): string {
  if (item.format === 'keg') return 'keg';
  if (item.format === 'case') return `case of ${item.units_per_case ?? '?'} x ${Math.round(item.size_ml)} ml`;
  return `${Math.round(item.size_ml)} ml`;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** The sheet: each category A to Z by name, then the batches. Empty sections are left off. */
export function printableCount(items: PriceItem[], batches: BatchCountLine[] = [], venue = ''): PrintableCount {
  const sections: PrintSection[] = (['spirit', 'wine', 'sake', 'beer'] as const)
    .map((category) => ({
      heading: INVENTORY_CATEGORY_LABEL[category],
      rows: items
        .filter((i) => i.category === category)
        .sort(byName)
        .map((i) => ({
          name: i.name.trim() || 'Untitled',
          detail: [i.type, sizeText(i)].filter(Boolean).join(' · '),
          open: i.format === 'case' ? ('loose' as const) : ('tenths' as const),
          par: i.par != null && i.par > 0 ? String(i.par) : '',
        })),
    }))
    .filter((s) => s.rows.length > 0);
  if (batches.length) {
    sections.push({
      heading: 'Batches',
      rows: [...batches].sort(byName).map((b) => ({ name: b.name.trim() || 'Untitled', detail: b.detail, open: 'tenths' as const, par: '' })),
    });
  }
  return { venue: venue.trim(), sections, rows: sections.reduce((n, s) => n + s.rows.length, 0) };
}

export function printableFileName(sheet: PrintableCount, on: Date = new Date()): string {
  const slug = sheet.venue
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const day = `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
  return `${slug ? `${slug}-` : ''}count-sheet-${day}`;
}

const INK: [number, number, number] = [30, 27, 22];
const MUTED: [number, number, number] = [110, 102, 90];
const BRASS: [number, number, number] = [176, 141, 87];
const RULE: [number, number, number] = [200, 192, 178];

/** The PDF: letter, portrait, a header to fill in, then a table per section with tall rows for handwriting. */
export function printableCountPdfBytes(sheet: PrintableCount, printedOn: Date = new Date()): ArrayBuffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const margin = 40;
  const pageWidth = doc.internal.pageSize.getWidth();
  const width = pageWidth - margin * 2;
  const printed = printedOn.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...BRASS);
  doc.text('SHAKEWISE · COUNT SHEET', margin, margin);
  doc.setTextColor(...MUTED);
  doc.text(pdfText(`Printed ${printed}`), margin + width, margin, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text(pdfText(sheet.venue ? `${sheet.venue} count` : 'Inventory count'), margin, margin + 30);

  // Blanks for the date and who counted.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  let y = margin + 58;
  const blank = (label: string, x: number, w: number) => {
    doc.setTextColor(...INK);
    doc.text(label, x, y);
    doc.setDrawColor(...RULE);
    doc.line(x + doc.getTextWidth(label) + 6, y + 2, x + w, y + 2);
  };
  blank('Date', margin, 170);
  blank('Counted by', margin + 190, width - 190);
  y += 18;
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  const help =
    'Full: whole bottles, kegs or cases. Open: how much of the open one is left in tenths (.5 is half), or loose cans for a case. ' +
    'Done? Photograph this sheet and use Upload an existing count, or type it in with Start a count.';
  const helpLines = doc.splitTextToSize(pdfText(help), width) as string[];
  doc.text(helpLines, margin, y);
  y += helpLines.length * 11 + 6;

  for (const section of sheet.sections) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin, top: margin, bottom: margin + 14 },
      head: [[pdfText(section.heading), 'Par', 'Full', 'Open', 'Notes']],
      body: section.rows.map((r) => [`${pdfText(r.name)}\n${pdfText(r.detail)}`, r.par, '', r.open === 'loose' ? 'loose' : 'tenths', '']),
      theme: 'grid',
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 10, textColor: INK, lineColor: RULE, lineWidth: 0.5, cellPadding: { top: 5, bottom: 5, left: 5, right: 5 }, minCellHeight: 30, valign: 'middle' },
      headStyles: { fillColor: [244, 239, 230], textColor: INK, fontStyle: 'bold', fontSize: 10, minCellHeight: 18 },
      columnStyles: {
        0: { cellWidth: width - 36 - 64 - 64 - 110 },
        1: { cellWidth: 36, halign: 'center', textColor: MUTED },
        2: { cellWidth: 64 },
        3: { cellWidth: 64, halign: 'right', valign: 'bottom', textColor: [190, 182, 168], fontSize: 7 },
        4: { cellWidth: 110 },
      },
      didDrawCell: (data) => {
        if (data.section !== 'body' || data.column.index !== 0) return;
        const [name, detail] = (data.cell.raw as string).split('\n');
        if (!detail) return;
        // Redraw the cell's text: the name in ink, the details muted beneath it.
        const { x, y: top, width: w, height: h } = data.cell;
        doc.setFillColor(255, 255, 255);
        doc.rect(x + 1, top + 1, w - 2, h - 2, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(name, w - 10)[0] as string, x + 5, top + h / 2 - 2);
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(doc.splitTextToSize(detail, w - 10)[0] as string, x + 5, top + h / 2 + 9);
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }

  if (sheet.rows === 0) {
    doc.setFontSize(11);
    doc.setTextColor(...MUTED);
    doc.text('Add bottles to your price list and they show up here.', margin, y + 10);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    const h = doc.internal.pageSize.getHeight();
    doc.text(pdfText(sheet.venue ? `${sheet.venue} · count sheet` : 'Count sheet'), margin, h - margin + 10);
    doc.text(`Page ${p} of ${pages}`, margin + width, h - margin + 10, { align: 'right' });
  }
  return doc.output('arraybuffer');
}
