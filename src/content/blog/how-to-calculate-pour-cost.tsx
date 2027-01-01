import Link from 'next/link';
import { costPct, costPerOz, formatMoney, formatPct, KEG_SIZES_OZ, kegCostPerOz, mlToOz, pourCost, poursPerContainer } from '@/lib/costing';
import { lineCost, MARGARITA, MARGARITA_COST } from './example-margarita';
import { H2, List, Sum, Table } from './parts';

const perOz = costPerOz(28, 750);
const pour = pourCost(perOz, 2);
const heavy = pourCost(perOz, 2.25);
const raised = pourCost(costPerOz(32, 750), 2);

/** The same tequila in three bottle sizes (example prices). */
const SIZES = [
  { size: '750 ml', ml: 750, price: 28 },
  { size: '1 liter', ml: 1000, price: 36 },
  { size: '1.75 liter', ml: 1750, price: 58 },
];

/** A $16 bottle of wine poured in 5 oz glasses, then with one bottle in ten going off before it's finished. */
const glasses = poursPerContainer(mlToOz(750), 5);
const glass = pourCost(costPerOz(16, 750), 5);
const glassWithWaste = pourCost(costPerOz(16, 750, 0.1), 5);

/** A $190 half barrel poured in 16 oz pints, with and without 10% lost to foam and line cleaning. */
const keg = KEG_SIZES_OZ.halfBarrel;
const pint = pourCost(kegCostPerOz(190, keg), 16);
const pintWithWaste = pourCost(kegCostPerOz(190, keg, 0.1), 16);
const pintsWithWaste = poursPerContainer(keg, 16, 0.1);

/** A month of beverage cost, from the counts and the invoices. */
const OPENING = 4000;
const PURCHASES = 2600;
const CLOSING = 3900;
const SALES = 12500;
const USED = OPENING + PURCHASES - CLOSING;

export default function HowToCalculatePourCost() {
  return (
    <>
      <p>
        Pour cost is what a drink costs you, as a share of what you charge for it. If a pour costs you $2 and sells for $10, your pour
        cost is 20%: twenty cents of every dollar went into the glass.
      </p>
      <Sum>Pour cost % = cost of the drink ÷ menu price × 100</Sum>
      <p>The formula is short. Getting an honest number for the cost of the drink is the part that takes care.</p>

      <H2>One spirit pour</H2>
      <p>
        Say a 750 ml bottle of tequila costs you $28, you pour 2 oz, and you charge $12. These are example prices, so swap in the ones
        from your own invoice.
      </p>
      <ol className="list-decimal space-y-2 pl-5 marker:text-brass">
        <li>
          <b className="text-cream">Turn the bottle into ounces.</b> There are 29.57 ml in an ounce, so 750 ml is {mlToOz(750).toFixed(2)} oz.
        </li>
        <li>
          <b className="text-cream">Find the cost per ounce.</b> $28 ÷ {mlToOz(750).toFixed(2)} = {formatMoney(perOz)}.
        </li>
        <li>
          <b className="text-cream">Multiply by the pour.</b> Two ounces cost {formatMoney(pour)}.
        </li>
        <li>
          <b className="text-cream">Divide by the menu price.</b> {formatMoney(pour)} ÷ $12 = {formatPct(costPct(pour, 12))}.
        </li>
      </ol>

      <H2>A whole cocktail</H2>
      <p>A cocktail works the same way. Cost each ingredient, add them up, then divide by the price. Here is an example margarita:</p>
      <Table
        label="What an example margarita costs"
        head={['Ingredient', 'You pay', 'In the drink', 'Cost']}
        rows={MARGARITA.map((i) => [i.name, i.bought, `${i.quantity} oz`, formatMoney(lineCost(i))])}
        total={['Total', '', '', formatMoney(MARGARITA_COST)]}
      />
      <p>
        At $14, that margarita runs {formatMoney(MARGARITA_COST)} ÷ $14 = {formatPct(costPct(MARGARITA_COST, 14))}. The tequila alone would
        have read {formatPct(costPct(lineCost(MARGARITA[0]), 14))}, which is why the modifiers and juice need to be in there. Add the
        garnish and the salt too if you want the full picture.
      </p>

      <H2>How do you cost a liter or a 1.75?</H2>
      <p>
        Cost each bottle size on its own. Bigger bottles usually cost less per ounce, so the same tequila poured from a 1.75 costs less than
        from a 750. These are example prices:
      </p>
      <Table
        label="The same tequila in three bottle sizes"
        head={['Bottle', 'You pay', 'Per ounce', '2 oz pour']}
        rows={SIZES.map((b) => [b.size, formatMoney(b.price), formatMoney(costPerOz(b.price, b.ml)), formatMoney(pourCost(costPerOz(b.price, b.ml), 2))])}
      />
      <p>If you switch the well from 750s to 1.75s, change the size and price in your costing. Otherwise your pour cost quietly drifts.</p>

      <H2>How do you cost a glass of wine?</H2>
      <p>
        Wine by the glass works like a spirit pour, with a bigger pour. A 750 ml bottle at $16 gives {glasses} full 5 oz glasses, and each
        glass costs {formatMoney(glass)}. At $13 a glass, that is {formatPct(costPct(glass, 13))}.
      </p>
      <p>
        Open bottles go off, so count that loss. If one bottle in ten gets poured out before it&apos;s finished, cost the wine with 10% waste.
        The glass then costs {formatMoney(glassWithWaste)}, and the same $13 glass runs {formatPct(costPct(glassWithWaste, 13))}.
      </p>

      <H2>How do you cost a draft beer?</H2>
      <p>
        A half barrel holds {keg.toLocaleString('en-US')} oz. At $190 a keg, a 16 oz pint costs {formatMoney(pint)} if every ounce reaches a
        glass. Foam, line cleaning and the first pours off a new keg mean it doesn&apos;t. With 10% lost, the keg gives {pintsWithWaste} pints,
        and each pint costs {formatMoney(pintWithWaste)}.
      </p>
      <p>
        At $7 a pint, that is {formatPct(costPct(pint, 7))} on paper and {formatPct(costPct(pintWithWaste, 7))} with the loss counted. Use the
        second number when you price.
      </p>

      <H2>What is a good pour cost?</H2>
      <p>
        It depends on your room, your rent and your menu. As a starting point, Shakewise sets 20% for spirits and cocktails, 25% for beer
        and 30% for wine and sake, and you can change the target on any drink. Your own target matters more than anyone else&apos;s average.
      </p>

      <H2>What throws the number off?</H2>
      <List>
        <li>
          <b className="text-cream">Heavy pours.</b> A 2.25 oz pour of that same tequila costs {formatMoney(heavy)}, which takes a $12 drink
          from {formatPct(costPct(pour, 12))} to {formatPct(costPct(heavy, 12))}.
        </li>
        <li>
          <b className="text-cream">Old prices.</b> If the bottle goes from $28 to $32, the pour goes from {formatMoney(pour)} to{' '}
          {formatMoney(raised)}, and the menu doesn&apos;t change itself. Check costs whenever an invoice changes.
        </li>
        <li>
          <b className="text-cream">Treating a liter like a 750.</b> They hold different amounts, so the cost per ounce changes with the
          bottle size.
        </li>
        <li>
          <b className="text-cream">Leaving out waste.</b> Foam, line loss and spills all cost money. On draft beer it adds up fast.
        </li>
      </List>
      <H2>How often should you re-check your pour costs?</H2>
      <p>
        Re-check a drink&apos;s cost every time the invoice price of one of its bottles changes, and again at each inventory count.
        Distributor prices move without anyone telling the menu.
      </p>
      <p>
        The tequila going from $28 to $32 adds {formatMoney(raised - pour)} to every 2 oz pour. If the bar pours that tequila 300 times a
        month, that is {formatMoney((raised - pour) * 300)} a month that the menu prices don&apos;t cover. Scanning each invoice as it arrives
        catches the change the day it happens.
      </p>

      <H2>How is pour cost different from your beverage cost for the month?</H2>
      <p>
        Pour cost is what one drink should cost, on paper. Beverage cost for the month is what the bar actually used, from your counts and
        your invoices:
      </p>
      <Sum>Beverage cost % = (opening inventory + purchases − closing inventory) ÷ beverage sales × 100</Sum>
      <p>
        Say the month opened with {formatMoney(OPENING)} of stock, you bought {formatMoney(PURCHASES)}, and the closing count came to{' '}
        {formatMoney(CLOSING)}. The bar used {formatMoney(USED)}. On {formatMoney(SALES)} of drink sales, that is{' '}
        {formatPct(costPct(USED, SALES))}.
      </p>
      <p>
        If every drink is priced at 20%, the extra {formatPct(costPct(USED, SALES) - 0.2)} is about {formatMoney(USED - 0.2 * SALES)} of
        product that left without being sold. Over-pours, comps, spills and theft all land there. Counting by bottle shows which bottles it
        came from.
      </p>
      <p>
        Once you know what a drink costs, the next step is{' '}
        <Link href="/blog/how-to-price-a-cocktail" className="text-brass underline">
          pricing it to hit your target
        </Link>
        .
      </p>
    </>
  );
}
