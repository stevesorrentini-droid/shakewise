import { test, expect } from '@playwright/test';
import writeExcelFile from 'write-excel-file/universal';
import readExcelFile from 'read-excel-file/node';
import {
  csvToText,
  googleExportUrl,
  importFileKind,
  inBatches,
  mergeReads,
  parseGoogleLink,
  sheetsToText,
  splitIntoParts,
} from '../../src/lib/bottle-import';
import { cleanInvoice } from '../../src/lib/invoice';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-xyz';

test.describe('Which reader a file needs', () => {
  test('spreadsheets, PDFs and photos are recognised by name or type', () => {
    expect(importFileKind({ name: 'Back bar.XLSX', type: '' })).toBe('xlsx');
    expect(importFileKind({ name: 'inventory', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })).toBe('xlsx');
    expect(importFileKind({ name: 'order guide.csv', type: 'text/csv' })).toBe('csv');
    expect(importFileKind({ name: 'list.tsv', type: '' })).toBe('csv');
    expect(importFileKind({ name: 'price list.pdf', type: 'application/pdf' })).toBe('pdf');
    expect(importFileKind({ name: 'IMG_2231.HEIC', type: 'image/heic' })).toBe('image');
  });

  test('old .xls files and other files are turned away with a reason', () => {
    expect(importFileKind({ name: 'inventory 2019.xls', type: 'application/vnd.ms-excel' })).toBe('old-excel');
    expect(importFileKind({ name: 'notes.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })).toBe(
      'unsupported',
    );
    expect(importFileKind({ name: 'list.numbers', type: '' })).toBe('unsupported');
  });
});

test.describe('Google links', () => {
  test('a Sheets link gives its id and the tab you were on', () => {
    expect(parseGoogleLink(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=482193`)).toEqual({ kind: 'sheet', id: ID, gid: '482193' });
    expect(parseGoogleLink(`  https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing  `)).toEqual({ kind: 'sheet', id: ID, gid: null });
    expect(parseGoogleLink(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=7`)).toEqual({ kind: 'sheet', id: ID, gid: '7' });
  });

  test('a Docs link gives its id', () => {
    expect(parseGoogleLink(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toEqual({ kind: 'doc', id: ID });
  });

  test('the server only fetches an export address built from the id', () => {
    expect(googleExportUrl({ kind: 'sheet', id: ID, gid: '5' })).toBe(`https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`);
    expect(googleExportUrl({ kind: 'doc', id: ID })).toBe(`https://docs.google.com/document/d/${ID}/export?format=txt`);
  });

  test('anything else is refused with a plain reason', () => {
    const error = (s: string) => {
      const r = parseGoogleLink(s);
      return 'error' in r ? r.error : null;
    };
    expect(error('my inventory sheet')).toContain('Paste the whole link');
    expect(error(`https://drive.google.com/file/d/${ID}/view`)).toContain('Google Drive file link');
    expect(error('https://example.com/spreadsheets/d/' + ID)).toContain('Only Google Sheets and Google Docs');
    expect(error(`http://docs.google.com/spreadsheets/d/${ID}/edit`)).toContain('Only Google Sheets and Google Docs');
    // Look-alike hosts are not Google.
    expect(error(`https://docs.google.com.evil.example/spreadsheets/d/${ID}`)).toContain('Only Google Sheets and Google Docs');
    expect(error('https://docs.google.com/presentation/d/' + ID)).toContain('doesn’t look like');
    expect(error('https://docs.google.com/spreadsheets/d/short')).toContain('doesn’t look like');
    expect(error('https://docs.google.com/spreadsheets/d/%2F..%2F..%2Fsecret0000000000000/edit')).toContain('doesn’t look like');
  });
});

test.describe('Spreadsheets to text', () => {
  test('every tab, with blank rows and trailing blank cells dropped', () => {
    const text = sheetsToText([
      {
        sheet: 'Spirits',
        data: [
          ['Item', 'Size', 'Cost', null],
          ['Buffalo Trace', '750ml', 27.75, null],
          [null, null, null],
          ['Tito’s, Handmade', '1.75L', 32.5],
        ],
      },
      { sheet: 'Empty', data: [[null, ''], []] },
      { sheet: 'Wine', data: [['Item', 'Cost'], ['Kim Crawford "SB"', 11]] },
    ]);
    expect(text).toBe(
      [
        '## Sheet: Spirits',
        'Item,Size,Cost',
        'Buffalo Trace,750ml,27.75',
        '"Tito’s, Handmade",1.75L,32.5',
        '',
        '## Sheet: Wine',
        'Item,Cost',
        '"Kim Crawford ""SB""",11',
      ].join('\n'),
    );
  });

  test('dates and long decimals come out short', () => {
    expect(sheetsToText([{ sheet: 'S', data: [['Counted', new Date('2026-11-30T00:00:00Z'), 1 / 3]] }])).toBe(
      '## Sheet: S\nCounted,2026-11-30,0.3333',
    );
  });

  test('a real .xlsx file round-trips', async () => {
    const blob = await writeExcelFile(
      [
        [{ value: 'Item' }, { value: 'Cost' }],
        [{ value: 'Hendrick’s Gin' }, { value: 38, type: Number }],
      ],
      { sheet: 'Gin' },
    ).toBlob();
    const sheets = await readExcelFile(Buffer.from(await blob.arrayBuffer()));
    expect(sheetsToText(sheets)).toBe('## Sheet: Gin\nItem,Cost\nHendrick’s Gin,38');
  });

  test('CSV and tab-separated files read the same way', () => {
    expect(csvToText('﻿Item,Cost\r\nBuffalo Trace,27.75\r\n,,\r\n\r\n', 'order guide')).toBe(
      '## Sheet: order guide\nItem,Cost\nBuffalo Trace,27.75',
    );
    expect(csvToText('Item\tCost\nTito’s\t32.50\n')).toBe('## Sheet: Sheet\nItem,Cost\nTito’s,32.50');
    expect(csvToText('\n , \n')).toBe('');
  });
});

test.describe('Long lists are read in parts', () => {
  const sheet = (name: string, rows: number) =>
    [`## Sheet: ${name}`, 'Item,Cost', ...Array.from({ length: rows }, (_, i) => `${name} ${i + 1},${10 + i}`)].join('\n');

  test('a short list is one part', () => {
    const { parts, skippedRows } = splitIntoParts(sheet('Spirits', 5), 80);
    expect(parts).toEqual([sheet('Spirits', 5)]);
    expect(skippedRows).toBe(0);
  });

  test('every part repeats its tab name and column headings', () => {
    const { parts } = splitIntoParts(sheet('Spirits', 5), 2);
    expect(parts).toEqual([
      '## Sheet: Spirits\nItem,Cost\nSpirits 1,10\nSpirits 2,11',
      '## Sheet: Spirits (continued)\nItem,Cost\nSpirits 3,12\nSpirits 4,13',
      '## Sheet: Spirits (continued)\nItem,Cost\nSpirits 5,14',
    ]);
  });

  test('each tab starts its own part with its own headings', () => {
    const { parts } = splitIntoParts(`${sheet('Spirits', 2)}\n\n${sheet('Beer', 1)}`, 80);
    expect(parts).toEqual(['## Sheet: Spirits\nItem,Cost\nSpirits 1,10\nSpirits 2,11', '## Sheet: Beer\nItem,Cost\nBeer 1,10']);
  });

  test('a tab with only headings, and text with no tab name (a Google Doc), are handled', () => {
    expect(splitIntoParts('## Sheet: Notes\nJust a title').parts).toEqual([]);
    expect(splitIntoParts('Bar inventory\nBuffalo Trace 750 $27.75\nTito’s 1.75L $32.50').parts).toEqual([
      '## Sheet: Sheet\nBar inventory\nBuffalo Trace 750 $27.75\nTito’s 1.75L $32.50',
    ]);
  });

  test('Windows line breaks (how form uploads arrive) split the same way', () => {
    expect(splitIntoParts(sheet('Spirits', 3).replace(/\n/g, '\r\n'), 2).parts).toEqual([
      '## Sheet: Spirits\nItem,Cost\nSpirits 1,10\nSpirits 2,11',
      '## Sheet: Spirits (continued)\nItem,Cost\nSpirits 3,12',
    ]);
  });

  test('rows past the limit are counted, not read', () => {
    const { parts, skippedRows } = splitIntoParts(sheet('Spirits', 25), 10, 20);
    expect(parts).toHaveLength(2);
    expect(parts.join('\n')).not.toContain('Spirits 21,');
    expect(skippedRows).toBe(5);
  });
});

test.describe('Putting the parts back together', () => {
  test('lines from every part are kept, and the same bottle twice is ticked only once', () => {
    const line = (name: string, price: number) => ({
      name,
      category: 'spirit',
      type: 'Bourbon',
      size_ml: 750,
      format: 'bottle',
      price,
      units_per_case: null,
      quantity: null,
      note: null,
    });
    const merged = mergeReads([{ lines: [line('Buffalo Trace', 27.75)] }, 'nonsense', { lines: [line('Buffalo Trace', 28)] }, null]);
    expect(merged.lines).toHaveLength(2);
    const read = cleanInvoice(merged);
    expect(read.lines.map((l) => l.include)).toEqual([true, false]);
    expect(read.lines[1].note).toContain('Same bottle as line 1');
  });

  test('parts run a few at a time and keep their order', async () => {
    let running = 0;
    let most = 0;
    const tasks = [30, 5, 20, 1, 10].map((ms, i) => async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, ms));
      running -= 1;
      return i;
    });
    expect(await inBatches(tasks, 2)).toEqual([0, 1, 2, 3, 4]);
    expect(most).toBe(2);
    expect(await inBatches([], 6)).toEqual([]);
  });
});
