import type { Locator, Page } from '@playwright/test';

/**
 * Page object for the Cocktails tab: the cocktail list, the builder and its ingredient rows.
 */
export class CocktailsPage {
  readonly page: Page;

  readonly costPerServing: Locator;
  readonly actualPct: Locator;
  readonly targetStatus: Locator;
  readonly suggestedPrice: Locator;
  readonly newCocktailButton: Locator;
  readonly nameInput: Locator;
  readonly itemNames: Locator;
  readonly addBottleSelect: Locator;
  readonly ingredientRows: Locator;
  readonly examplePriceNotes: Locator;
  readonly linkBottleSelects: Locator;

  constructor(page: Page) {
    this.page = page;
    this.costPerServing = page.getByTestId('cocktail-cost-per-serving');
    this.actualPct = page.getByTestId('cocktail-actual-pct');
    this.targetStatus = page.getByTestId('cocktail-target-status');
    this.suggestedPrice = page.getByTestId('cocktail-suggested-price');
    this.newCocktailButton = page.getByTestId('new-cocktail');
    this.nameInput = page.getByTestId('cocktail-name');
    this.itemNames = page.getByTestId('cocktail-item-name');
    this.addBottleSelect = page.getByTestId('add-bottle-to-cocktail');
    this.ingredientRows = page.getByTestId('ingredient-row');
    this.examplePriceNotes = page.getByTestId('example-price-note');
    this.linkBottleSelects = page.getByTestId('link-bottle-select');
  }

  /** Opens the Cocktails tab. */
  async open(): Promise<void> {
    await this.page.getByTestId('tab-cocktails').click();
  }

  /** Starts a new cocktail, optionally naming it. */
  async newCocktail(name?: string): Promise<void> {
    await this.newCocktailButton.click();
    if (name !== undefined) await this.nameInput.fill(name);
  }

  /** The cocktail in the list with this name. */
  cocktailNamed(name: string): Locator {
    return this.itemNames.filter({ hasText: name });
  }

  /** Adds a bottle from the picker by its label, e.g. "Buffalo Trace · $28.00 (example)". */
  async addBottle(label: string): Promise<void> {
    await this.addBottleSelect.selectOption({ label });
  }

  /** Swaps a typed ingredient row (counting from 1) to a bottle from the picker. */
  async linkRowToBottle(row: number, label: string): Promise<void> {
    await this.linkBottleSelects.nth(row - 1).selectOption({ label });
  }

  ingredientName(row: number): Locator {
    return this.page.getByLabel(`Ingredient ${row} name`);
  }

  ingredientAmount(row: number): Locator {
    return this.page.getByLabel(`Ingredient ${row} amount`);
  }

  ingredientPrice(row: number): Locator {
    return this.page.getByLabel(`Ingredient ${row} price`);
  }

  /** Every input and dropdown in one ingredient row (counting from 1). */
  rowFields(row: number): Locator {
    return this.ingredientRows.nth(row - 1).locator('input, select');
  }
}
