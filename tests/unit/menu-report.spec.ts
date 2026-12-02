import { test, expect } from '@playwright/test';
import { escapeHtml, MAX_REPORT_LINES, readReportRequest, renderReportEmail, reportInput } from '../../src/lib/menu-report';
import { finish } from '../../src/lib/menu-check';

const line = (o: object) => ({ name: 'Old Fashioned', detail: 'Bourbon', kind: 'cocktail', cost: 2.84, menuPrice: 14, target: 0.2, ...o });

test.describe('Menu report: what the server accepts', () => {
  test('redoes the math itself: a status sent by the browser is ignored', () => {
    const read = readReportRequest({ lines: [{ ...line({}), status: 'on', pct: 0.01, suggested: 1 }] });
    expect('lines' in read && read.lines[0]).toMatchObject({ status: 'over', suggested: 14.25 });
    expect('lines' in read && read.lines[0].pct).toBeCloseTo(0.2029, 3);
  });

  test('worst cost % first, like the screen', () => {
    const read = readReportRequest({
      lines: [line({ name: 'A', cost: 2, menuPrice: 14 }), line({ name: 'B', cost: 4, menuPrice: 14 }), line({ name: 'C', menuPrice: null })],
    });
    expect('lines' in read && read.lines.map((l) => l.name)).toEqual(['B', 'A', 'C']);
  });

  test('refuses an empty menu or one too long to email, and drops nameless lines', () => {
    expect(readReportRequest({ lines: [] })).toEqual({ error: 'There’s nothing on the menu to report yet.' });
    expect(readReportRequest(null)).toEqual({ error: 'There’s nothing on the menu to report yet.' });
    expect(readReportRequest({ lines: [line({ name: '  ' })] })).toEqual({ error: 'There’s nothing on the menu to report yet.' });
    const tooMany = Array.from({ length: MAX_REPORT_LINES + 1 }, () => line({}));
    expect(readReportRequest({ lines: tooMany })).toEqual({ error: `That’s over ${MAX_REPORT_LINES} drinks. Filter the menu and try again.` });
  });

  test('bad numbers become blanks and a bad target becomes 20%, never an error in the email', () => {
    const read = readReportRequest({ lines: [line({ cost: 'abc', menuPrice: -5, target: 7, kind: 'nonsense', name: 'x'.repeat(300) })] });
    expect('lines' in read && read.lines[0]).toMatchObject({ cost: null, menuPrice: null, target: 0.2, kind: 'cocktail', status: 'no_cost' });
    expect('lines' in read && read.lines[0].name).toHaveLength(120);
  });

  test('what the browser sends is just the inputs', () => {
    const l = finish({ key: 'k', source: 'cocktail', id: '1', kind: 'cocktail', name: 'N', detail: 'D', cost: 1, menuPrice: 10, target: 0.2 });
    expect(reportInput([l])).toEqual([{ name: 'N', detail: 'D', kind: 'cocktail', cost: 1, menuPrice: 10, target: 0.2 }]);
  });
});

test.describe('Menu report: the email', () => {
  const lines = () => {
    const read = readReportRequest({ lines: [line({}), line({ name: 'House Red', kind: 'wine', cost: 2, menuPrice: 12, target: 0.25 }), line({ name: 'Lager', kind: 'beer', menuPrice: null })] });
    if ('error' in read) throw new Error(read.error);
    return read.lines;
  };

  test('the subject says how many drinks are over target', () => {
    expect(renderReportEmail(lines(), 'https://www.shakewise.app').subject).toBe('Your menu check-up: 1 drink over target');
  });

  test('every drink is listed with its fix, in the HTML and the plain text', () => {
    const email = renderReportEmail(lines(), 'https://www.shakewise.app');
    for (const body of [email.html, email.text]) {
      expect(body).toContain('Old Fashioned');
      expect(body).toContain('Charge $14.25 (+$0.25)');
      expect(body).toContain('House Red');
      expect(body).toContain('Needs a menu price');
    }
    expect(email.text).toContain('Over target: 1 of 2');
  });

  test('a drink name can never add HTML to the email', () => {
    const read = readReportRequest({ lines: [line({ name: '<img src=x onerror=alert(1)> "Mai Tai"' })] });
    const { html } = renderReportEmail('lines' in read ? read.lines : [], 'https://www.shakewise.app');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &quot;Mai Tai&quot;');
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });
});
