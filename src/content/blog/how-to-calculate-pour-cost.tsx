import Link from 'next/link';
import { costPct, costPerOz, formatMoney, formatPct, mlToOz, pourCost } from '@/lib/costing';
import { lineCost, MARGARITA, MARGARITA_COST } from './example-margarita';
import { H2, List, Sum, Table } from './parts';

const perOz = costPerOz(28, 750);
const pour = pourCost(perOz, 2);
const heavy = pourCost(perOz, 2.25);
const raised = pourCost(costPerOz(32, 750), 2);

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

      <H2>What is a good pour cost?</H2>
      <p>
        It depends on your room, your rent and your menu. As a starting point, Shakewise sets 20% for spirits and cocktails, 25% for beer
        and 30% for wine and sake, and you can change the target on any drink. Your own target matters more than anyone else&apos;s average.
      </p>

      <H2>What throws the number off</H2>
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
