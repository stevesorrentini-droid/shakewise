import Link from 'next/link';
import { costPct, formatMoney, formatPct, suggestedPrice } from '@/lib/costing';
import { MARGARITA, MARGARITA_COST } from './example-margarita';
import { H2, List, Sum, Table } from './parts';

const exact = MARGARITA_COST / 0.2;
const price = suggestedPrice(MARGARITA_COST, 0.2);
/** The same drink with a quarter ounce less orange liqueur. */
const lighter = MARGARITA_COST - 0.25 * MARGARITA[1].unitCost;

export default function HowToPriceACocktail() {
  return (
    <>
      <p>To price a cocktail for a 20% pour cost, divide what it costs you by 0.20. That&apos;s the same as multiplying by five.</p>
      <Sum>Menu price = cost of the drink ÷ target pour cost</Sum>
      <p>
        You need the full cost of the drink first: every spirit, modifier, juice and syrup. If you don&apos;t have that yet, start with{' '}
        <Link href="/blog/how-to-calculate-pour-cost" className="text-brass underline">
          how to calculate pour cost
        </Link>
        .
      </p>

      <H2>A worked example</H2>
      <p>
        The example margarita in that article costs {formatMoney(MARGARITA_COST)} to make. Divide by 0.20 and you get {formatMoney(exact)}.
        Round up to the next quarter, {formatMoney(price)}, so rounding never pushes you over target.
      </p>
      <p>The target you pick moves the price a lot. The same drink at five targets:</p>
      <Table
        label="Menu price for the same drink at different targets"
        head={['Target', 'Menu price', 'Left after the pour']}
        rows={[0.18, 0.2, 0.22, 0.25, 0.3].map((t) => {
          const p = suggestedPrice(MARGARITA_COST, t);
          return [`${Math.round(t * 100)}%`, formatMoney(p), formatMoney(p - MARGARITA_COST)];
        })}
      />

      <H2>When the price looks wrong for your room</H2>
      <p>The formula gives you a floor for your target. It doesn&apos;t know your guests or the bar next door. If the number feels too high:</p>
      <List>
        <li>
          <b className="text-cream">Look at the spec.</b> Taking the orange liqueur from 0.75 oz to 0.5 oz drops the cost to{' '}
          {formatMoney(lighter)} and the 20% price to {formatMoney(suggestedPrice(lighter, 0.2))}. Taste it before you change it.
        </li>
        <li>
          <b className="text-cream">Look at the bottle.</b> A different well or modifier can bring the cost down without touching the recipe.
        </li>
        <li>
          <b className="text-cream">Accept a higher cost on purpose.</b> At $14 this drink runs {formatPct(costPct(MARGARITA_COST, 14))}. That
          can be fine if other drinks on the menu sit well under target.
        </li>
      </List>
      <p>If the number feels too low, you may have room to charge what the drink is worth. Being under target is allowed.</p>

      <H2>Look at dollars as well as percent</H2>
      <p>
        A percentage can hide the money. A drink that costs $1.50 and sells for $9 runs {formatPct(costPct(1.5, 9))} and leaves{' '}
        {formatMoney(7.5)}. A drink that costs $4 and sells for $16 runs {formatPct(costPct(4, 16))} and leaves {formatMoney(12)}. The second
        one misses a 20% target and still puts more in the register each time it sells.
      </p>
      <p>Use the target to set prices, then look at the dollars before you cut anything from the menu.</p>
    </>
  );
}
