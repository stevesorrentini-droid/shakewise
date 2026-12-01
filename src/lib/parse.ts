/**
 * The one number reader for everything a person types or pastes: prices, sizes, pours, targets.
 * Every screen uses it, so "$28", "28.00" and "1,234.50" mean the same thing everywhere.
 */

/**
 * Text -> number, or null when it isn't a clear number.
 * - A leading "$", a trailing "%" and outer spaces are ignored: "$1,234.50" -> 1234.5, "20 %" -> 20.
 *   A space inside a number ("2 8") is refused: it's a typo, not 28.
 * - Commas only as thousands separators ("1,234"). "1,5" or "12,50" is refused rather than
 *   guessed: read the US way it would be 15 or 1,250, a 10x or 100x mistake on a price.
 * - Plain decimals only: no "1e3", "0x10" or "Infinity".
 */
export function parseAmount(text: string): number | null {
  const cleaned = text
    .replace(/ /g, ' ')
    .trim()
    .replace(/^(-?)\$\s*/, '$1')
    .replace(/\s*%$/, '');
  if (cleaned === '') return null;
  let digits = cleaned;
  if (cleaned.includes(',')) {
    if (!/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(cleaned)) return null;
    digits = cleaned.replace(/,/g, '');
  }
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

/** Why parseAmount refused some text, in plain words (null when the text is fine or blank). */
export function amountProblem(text: string): string | null {
  if (text.trim() === '' || parseAmount(text) !== null) return null;
  if (text.includes(',')) return 'Use a period for cents (12.50), and commas only for thousands (1,250).';
  return 'Enter a number, like 12.50.';
}
