import { test, expect } from './pages/fixtures';

// The free calculator lives on the home page. Playwright starts the app
// for us (see webServer in playwright.config.ts).
//
// These are the original acceptance tests, written before the app existed. They use page objects
// (tests/pages/): CalculatorPage for the tab bar and the spirits pour calculator, CocktailsPage for
// the Cocktails tab. The fixtures in tests/pages/fixtures.ts hand each test the ones it asks for.

test.beforeEach(async ({ calculator }) => {
  await calculator.open();
});

test.describe('Spirits: pour calculator', () => {
  test('shows the right pour cost for Buffalo Trace', async ({ calculator }) => {
    // $28 for 750 ml = $1.10 per oz, so a 1.5 oz pour = $1.66
    await expect(calculator.spiritName).toHaveText('Buffalo Trace');
    await expect(calculator.costPerOz).toHaveText('$1.10');
    await expect(calculator.pourCost).toHaveText('$1.66');
    await expect(calculator.poursPerBottle).toHaveText('16');
  });

  test('cost % and status update when the sell price changes', async ({ calculator }) => {
    await calculator.setSellPrice('12');
    await expect(calculator.actualPct).toHaveText('13.8%');
    await expect(calculator.targetStatus).toHaveText('On target');

    await calculator.setSellPrice('6');
    await expect(calculator.actualPct).toHaveText('27.6%');
    await expect(calculator.targetStatus).toHaveText('Over target');
  });

  test('suggested price rounds up to the next 25 cents', async ({ calculator }) => {
    // $1.66 / 20% = $8.28, rounded up to $8.50
    await expect(calculator.suggestedPrice).toHaveText('$8.50');
    await calculator.useSuggestedPriceButton.click();
    await expect(calculator.sellPriceInput).toHaveValue('8.50');
  });

  test('rejects a negative bottle cost', async ({ calculator }) => {
    await calculator.setBottleCost('-5');
    await expect(calculator.bottleCostError).toHaveText("Bottle cost can't be negative.");
  });

  test('search filters the spirit list', async ({ calculator }) => {
    await calculator.searchSpirits('tequila');
    await expect(calculator.spiritItems).toHaveCount(5);
  });
});

test.describe('Cocktails', () => {
  test('Old Fashioned example costs $2.84 and is over target', async ({ cocktails }) => {
    await cocktails.open();
    await expect(cocktails.costPerServing).toHaveText('$2.84');
    await expect(cocktails.actualPct).toHaveText('20.3%');
    await expect(cocktails.targetStatus).toHaveText('Over target');
    await expect(cocktails.suggestedPrice).toHaveText('$14.25');
  });

  test('a new cocktail is saved after reloading the page', async ({ calculator, cocktails }) => {
    await cocktails.open();
    await cocktails.newCocktail('Test Martini');
    await calculator.reload();
    await cocktails.open();
    await expect(cocktails.cocktailNamed('Test Martini')).toBeVisible();
  });
});

test.describe('Cocktails: adding bottles', () => {
  test('example bottles can be added to a new cocktail without signing in', async ({ cocktails }) => {
    await cocktails.open();
    await cocktails.newCocktail();

    // 1.5 oz of Buffalo Trace at the $28/750 ml example price = $1.66.
    await cocktails.addBottle('Buffalo Trace · $28.00 (example)');
    await expect(cocktails.ingredientRows).toHaveCount(1);
    await expect(cocktails.ingredientName(1)).toHaveValue('Buffalo Trace');
    await expect(cocktails.costPerServing).toHaveText('$1.66');
    await expect(cocktails.examplePriceNotes).toBeVisible();

    // A second bottle gets its own row: + 1.5 oz Tanqueray ($30/1 L) = $2.99 total.
    await cocktails.addBottle('Tanqueray · $30.00 (example)');
    await expect(cocktails.ingredientRows).toHaveCount(2);
    await expect(cocktails.costPerServing).toHaveText('$2.99');

    // Typing your real price clears the example warning for that row.
    await cocktails.ingredientPrice(1).fill('26.5');
    await expect(cocktails.examplePriceNotes).toHaveCount(1);
  });

  test('a typed ingredient row can be swapped to an example bottle', async ({ cocktails }) => {
    await cocktails.open();
    await cocktails.newCocktail();
    await cocktails.ingredientAmount(1).fill('2');
    await cocktails.linkRowToBottle(1, 'Rittenhouse Rye · $27.00 (example)');

    await expect(cocktails.ingredientName(1)).toHaveValue('Rittenhouse Rye');
    await expect(cocktails.ingredientAmount(1)).toHaveValue('2');
  });
});

test.describe('Phones', () => {
  test('no tab is wider than the screen on a small phone, a phone or a tablet', async ({ page, calculator }) => {
    for (const width of [360, 390, 820]) {
      await page.setViewportSize({ width, height: 844 });
      await calculator.open();
      for (const tab of ['spirits', 'wine', 'sake', 'beer', 'cocktails', 'menu']) {
        await calculator.openTab(tab);
        const tooWide = await calculator.horizontalOverflow();
        expect(tooWide, `${tab} tab at ${width}px overflows by ${tooWide}px`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('all seven tabs fit on an iPhone screen without swiping', async ({ page, calculator }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await calculator.open();
    const [scroll, visible] = await calculator.tabList.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(scroll).toBeLessThanOrEqual(visible);
    expect(await calculator.tab('menu').innerText()).toBe('Menu'); // the visible label on phones
  });

  test('every cocktail ingredient field fits on a phone without scrolling sideways', async ({ page, calculator, cocktails }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await calculator.open();
    await cocktails.open();
    for (const field of await cocktails.rowFields(1).all()) {
      const box = await field.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    }
  });
});
