import { test, expect } from '@playwright/test';
import { amountProblem, parseAmount } from '../../src/lib/parse';

test.describe('Reading numbers people type or paste', () => {
  test('$ signs, % signs, spaces and thousands commas are fine', () => {
    expect(parseAmount('28')).toBe(28);
    expect(parseAmount('$28.00')).toBe(28);
    expect(parseAmount(' $1,234.50 ')).toBe(1234.5);
    expect(parseAmount('20%')).toBe(20);
    expect(parseAmount('$ 28')).toBe(28);
    expect(parseAmount('20 %')).toBe(20);
    expect(parseAmount('-$5')).toBe(-5);
    expect(parseAmount('.5')).toBe(0.5);
    expect(parseAmount('28.')).toBe(28); // mid-typing "28.75"
    expect(parseAmount('-5')).toBe(-5); // read, so the screen can say it can't be negative
  });

  test('ambiguous commas are refused, not guessed (12,50 is not $1,250)', () => {
    expect(parseAmount('12,50')).toBeNull();
    expect(parseAmount('1,5')).toBeNull();
    expect(parseAmount('1,23,456')).toBeNull();
  });

  test('anything that is not a plain number is refused', () => {
    for (const bad of ['abc', '1.2.3', '1e3', '0x10', 'Infinity', '$', '2 8', '']) {
      expect(parseAmount(bad), bad).toBeNull();
    }
  });

  test('a refused number explains itself in plain words', () => {
    expect(amountProblem('12,50')).toBe('Use a period for cents (12.50), and commas only for thousands (1,250).');
    expect(amountProblem('abc')).toBe('Enter a number, like 12.50.');
    expect(amountProblem('$28')).toBeNull();
    expect(amountProblem('')).toBeNull();
  });
});
