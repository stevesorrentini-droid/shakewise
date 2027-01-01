import Link from 'next/link';
import {
  cocktailCost,
  costPct,
  costPerOz,
  formatMoney,
  formatPct,
  KEG_SIZES_OZ,
  kegCostPerOz,
  pourCost,
  suggestedPrice,
  unitCostFor,
  type Ingredient,
} from '@/lib/costing';
import { MARGARITA, MARGARITA_COST } from './example-margarita';
import { H2, List, Sum, Table } from './parts';

const exact = MARGARITA_COST / 0.2;
const price = suggestedPrice(MARGARITA_COST, 0.2);
/** The same drink with a quarter ounce less orange liqueur. */
const lighter = MARGARITA_COST - 0.25 * MARGARITA[1].unitCost;

/** A 5 oz glass from a $16 bottle, counting one bottle in ten going off. */
const glass = pourCost(costPerOz(16, 750, 0.1), 5);
/** A 16 oz pint from a $190 half barrel, with 10% lost to foam and line cleaning. */
const pint = pourCost(kegCostPerOz(190, KEG_SIZES_OZ.halfBarrel, 0.1), 16);

/** The margarita after the tequila goes from $28 to $32 a bottle. */
const raisedCost = cocktailCost([{ ...MARGARITA[0], unitCost: unitCostFor(32, 750, 'ml', 'oz') }, ...MARGARITA.slice(1)]);
const oldPrice = suggestedPrice(MARGARITA_COST, 0.2);
const newPrice = suggestedPrice(raisedCost, 0.2);

/** An example mocktail: lime, agave and soda, at example prices. */
const MOCKTAIL: Ingredient[] = [
  { name: 'Lime juice', quantity: 1, unit: 'oz', unitCost: unitCostFor(9, 32, 'oz', 'oz') },
  { name: 'Agave syrup', quantity: 0.5, unit: 'oz', unitCost: unitCostFor(12, 32, 'oz', 'oz') },
  { name: 'Soda water', quantity: 4, unit: 'oz', unitCost: unitCostFor(1.5, 12, 'oz', 'oz') },
];
const mocktail = cocktailCost(MOCKTAIL);

/** The margarita batched for 24 drinks, with 5% left behind in the container and the pour spout. */
const SERVES = 24;
const batchCost = MARGARITA_COST * SERVES;
const servesAfterLoss = SERVES * 0.95;
const perServe = batchCost / servesAfterLoss;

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

      <H2>What does that look like for a real drink?</H2>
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

      <H2>How do you round a menu price?</H2>
      <p>
        Always round up from the formula&apos;s price, never down. Rounding down puts the drink over target before it is ever poured.
      </p>
      <p>
        Many menus use whole dollars. The margarita&apos;s 20% price of {formatMoney(price)} rounds up to{' '}
        {formatMoney(suggestedPrice(MARGARITA_COST, 0.2, 1))}, where it runs{' '}
        {formatPct(costPct(MARGARITA_COST, suggestedPrice(MARGARITA_COST, 0.2, 1)))}. Rounding it down to{' '}
        {formatMoney(suggestedPrice(MARGARITA_COST, 0.2, 1) - 1)} would make it{' '}
        {formatPct(costPct(MARGARITA_COST, suggestedPrice(MARGARITA_COST, 0.2, 1) - 1))}. That is a small miss on one drink. It is a real one
        on a house cocktail that sells every night.
      </p>
      <p>
        Keep prices consistent across the menu, too. Guests compare drinks that sit next to each other, so a cheap modifier shouldn&apos;t make
        one margarita a dollar less than its neighbour.
      </p>

      <H2>What if the price looks wrong for your room?</H2>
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

      <H2>How do you price a glass of wine or a draft beer?</H2>
      <p>
        The formula is the same; only the target changes. Shakewise starts wine at 30% and beer at 25%, and you can change either.
      </p>
      <p>
        A 5 oz glass from a $16 bottle costs {formatMoney(glass)}, counting one bottle in ten going off. At 30%, charge{' '}
        {formatMoney(suggestedPrice(glass, 0.3))}. Some bars use the rule that the first glass pays for the bottle. At $16 a glass, that
        glass runs {formatPct(costPct(glass, 16))}, well under a 30% target.
      </p>
      <p>
        A 16 oz pint from a $190 half barrel costs {formatMoney(pint)}, with 10% lost to foam and line cleaning. At 25%, charge{' '}
        {formatMoney(suggestedPrice(pint, 0.25))}.
      </p>

      <H2>What happens to your prices when an invoice goes up?</H2>
      <p>
        Your menu doesn&apos;t change when your costs do. Say the tequila in the margarita goes from $28 to $32 a bottle. The drink now costs{' '}
        {formatMoney(raisedCost)}, and the 20% price moves from {formatMoney(oldPrice)} to {formatMoney(newPrice)}.
      </p>
      <p>
        Leave the menu at {formatMoney(oldPrice)} and that margarita runs {formatPct(costPct(raisedCost, oldPrice))}. That is small on one
        drink, and it adds up across every drink with tequila in it. Check the prices on every drink that uses a bottle whenever that
        bottle&apos;s invoice price goes up.
      </p>

      <H2>How do you price a batched cocktail?</H2>
      <p>
        Price a batched cocktail per serve, the same way as a built one. Cost the whole batch, divide by the drinks it really pours, then
        divide by your target.
      </p>
      <p>
        Batching the margarita for {SERVES} drinks costs {formatMoney(batchCost)}. Water for dilution costs nothing, but some of the batch
        always stays in the container and the spout. If 5% is left behind, you pour about {servesAfterLoss.toFixed(1)} drinks, not {SERVES}.
        Each serve then costs {formatMoney(perServe)}, and the 20% price is {formatMoney(suggestedPrice(perServe, 0.2))}.
      </p>
      <p>
        Measure the batch by volume once, and count how many serves it actually gives over a few nights. Use that number, not the recipe
        math, when you price.
      </p>

      <H2>How do you price a mocktail?</H2>
      <p>
        A mocktail costs little to make, so a percentage target can give a price that&apos;s too low. This example, with lime, agave and soda,
        costs {formatMoney(mocktail)}. At 20%, the formula says {formatMoney(suggestedPrice(mocktail, 0.2))}.
      </p>
      <p>
        The same prep, glassware and bartender time go into it as into a cocktail. Price a mocktail on the dollars it leaves, not only on the
        percent. At $8, it leaves {formatMoney(8 - mocktail)} and runs {formatPct(costPct(mocktail, 8))}.
      </p>

      <H2>Should you look at dollars or percent?</H2>
      <p>
        A percentage can hide the money. A drink that costs $1.50 and sells for $9 runs {formatPct(costPct(1.5, 9))} and leaves{' '}
        {formatMoney(7.5)}. A drink that costs $4 and sells for $16 runs {formatPct(costPct(4, 16))} and leaves {formatMoney(12)}. The second
        one misses a 20% target and still puts more in the register each time it sells.
      </p>
      <p>Use the target to set prices, then look at the dollars before you cut anything from the menu.</p>
    </>
  );
}
