import { test as base } from '@playwright/test';
import { CalculatorPage } from './CalculatorPage';
import { CocktailsPage } from './CocktailsPage';

type Pages = {
  calculator: CalculatorPage;
  cocktails: CocktailsPage;
};

/**
 * Playwright's test, with the page objects ready to use:
 *   test('...', async ({ calculator, cocktails }) => { ... })
 */
export const test = base.extend<Pages>({
  calculator: async ({ page }, provide) => {
    await provide(new CalculatorPage(page));
  },
  cocktails: async ({ page }, provide) => {
    await provide(new CocktailsPage(page));
  },
});

export { expect } from '@playwright/test';
