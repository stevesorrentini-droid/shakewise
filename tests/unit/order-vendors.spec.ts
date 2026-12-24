import { expect, test } from '@playwright/test';
import { lastVendors, ordersByVendor } from '../../src/lib/order-vendors';

// The order list splits by who last delivered each bottle, so each rep gets their own message.

const o = (itemId: string) => ({ itemId });

test.describe('Orders by vendor', () => {
  test('each bottle goes to its latest named vendor; blank vendors are skipped', () => {
    const vendors = lastVendors([
      { priceItemId: 'bt', vendor: 'RNDC', receivedAt: '2026-11-01T12:00:00Z' },
      { priceItemId: 'bt', vendor: " Southern  Glazer's ", receivedAt: '2026-12-01T12:00:00Z' },
      { priceItemId: 'bt', vendor: '', receivedAt: '2026-12-10T12:00:00Z' },
      { priceItemId: 'cam', vendor: 'RNDC', receivedAt: '2026-12-02T12:00:00Z' },
    ]);
    expect([...vendors]).toEqual([
      ['bt', "Southern Glazer's"],
      ['cam', 'RNDC'],
    ]);
  });

  test("A to Z, one vendor however it's spelled, never-delivered last; none known is one list", () => {
    const groups = ordersByVendor([o('cam'), o('ml'), o('bt'), o('mod')], new Map([['cam', 'RNDC'], ['bt', "Southern Glazer's"], ['mod', 'rndc']]));
    expect(groups.map((g) => [g.vendor, g.orders.map((x) => x.itemId)])).toEqual([
      ['RNDC', ['cam', 'mod']],
      ["Southern Glazer's", ['bt']],
      [null, ['ml']],
    ]);
    expect(ordersByVendor([o('a')], new Map()).map((g) => g.vendor)).toEqual([null]);
  });
});
