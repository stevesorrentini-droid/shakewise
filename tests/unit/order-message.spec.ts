import { expect, test } from '@playwright/test';
import type { OrderLine } from '../../src/lib/inventory';
import { orderMailto, orderMessage } from '../../src/lib/order-message';

// The order list as a message for a rep: by category, how many of each, and no prices.

const o = (name: string, category: OrderLine['category'], format: OrderLine['format'], order: number): OrderLine => ({
  itemId: name,
  name,
  category,
  format,
  onHand: 0.4,
  par: order + 1,
  order,
  cost: 27,
});
const orders = [o('Buffalo Trace', 'spirit', 'bottle', 2), o('Campari', 'spirit', 'bottle', 1), o('Modelo Especial', 'beer', 'keg', 1), o('Miller Lite', 'beer', 'case', 3), o('Whispering Angel', 'wine', 'bottle', 6)];

test.describe('Order message', () => {
  test('grouped Spirits, Wine, Beer, one line each, with the venue and day; no prices or on-hand counts', () => {
    const text = orderMessage(orders, { venue: 'Harbor & Vine', date: new Date(2026, 11, 24) });
    expect(text).toBe(
      [
        'Order for Harbor & Vine, Thu, Dec 24',
        '',
        'Spirits',
        '- Buffalo Trace: 2 bottles',
        '- Campari: 1 bottle',
        '',
        'Wine',
        '- Whispering Angel: 6 bottles',
        '',
        'Beer',
        '- Modelo Especial: 1 keg',
        '- Miller Lite: 3 cases',
        '',
        'Thank you!',
      ].join('\n'),
    );
    expect(text).not.toContain('$');
    expect(text).not.toContain('0.4');
  });

  test('no venue name: just the day', () => {
    expect(orderMessage([orders[0]], { date: new Date(2026, 0, 5) }).split('\n')[0]).toBe('Order, Mon, Jan 5');
  });

  test('email link: subject with the venue, the order in the body', () => {
    const href = orderMailto('Order\n- Campari: 1 bottle', 'Harbor & Vine');
    expect(href.startsWith('mailto:?subject=Order%20for%20Harbor%20%26%20Vine&body=')).toBe(true);
    expect(decodeURIComponent(href.split('body=')[1])).toBe('Order\n- Campari: 1 bottle');
  });
});
