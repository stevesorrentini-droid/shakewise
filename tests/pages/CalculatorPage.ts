import type { Locator, Page } from '@playwright/test';
import { openApp, waitForApp } from '../helpers';

/**
 * Page object for the free calculator on the home page: the tab bar and the spirits pour calculator.
 * Tests ask it for screens and fields by name, so a changed test id is fixed here once.
 */
export class CalculatorPage {
  readonly page: Page;

  // Spirits: pour calculator
  readonly spiritName: Locator;
  readonly costPerOz: Locator;
  readonly pourCost: Locator;
  readonly poursPerBottle: Locator;
  readonly sellPriceInput: Locator;
  readonly actualPct: Locator;
  readonly targetStatus: Locator;
  readonly suggestedPrice: Locator;
  readonly useSuggestedPriceButton: Locator;
  readonly bottleCostInput: Locator;
  readonly bottleCostError: Locator;
  readonly spiritSearch: Locator;
  readonly spiritItems: Locator;

  // Tab bar
  readonly tabList: Locator;

  constructor(page: Page) {
    this.page = page;
    this.spiritName = page.getByTestId('calc-spirit-name');
    this.costPerOz = page.getByTestId('cost-per-oz');
    this.pourCost = page.getByTestId('pour-cost');
    this.poursPerBottle = page.getByTestId('pours-per-bottle');
    this.sellPriceInput = page.getByTestId('sell-price-input');
    this.actualPct = page.getByTestId('actual-pct');
    this.targetStatus = page.getByTestId('target-status');
    this.suggestedPrice = page.getByTestId('suggested-price');
    this.useSuggestedPriceButton = page.getByTestId('use-suggested-price');
    this.bottleCostInput = page.getByTestId('bottle-cost-input');
    this.bottleCostError = page.getByTestId('bottle-cost-error');
    this.spiritSearch = page.getByTestId('spirit-search');
    this.spiritItems = page.getByTestId('spirit-item');
    this.tabList = page.getByRole('tablist');
  }

  /** Opens the calculator and waits until it's interactive (see waitForApp). */
  async open(path = '/'): Promise<void> {
    await openApp(this.page, path);
  }

  /** Reloads the page and waits until it's interactive again. */
  async reload(): Promise<void> {
    await this.page.reload();
    await waitForApp(this.page);
  }

  /** A tab in the tab bar: spirits, wine, sake, beer, cocktails, batches or menu. */
  tab(name: string): Locator {
    return this.page.getByTestId(`tab-${name}`);
  }

  async openTab(name: string): Promise<void> {
    await this.tab(name).click();
  }

  async setSellPrice(price: string): Promise<void> {
    await this.sellPriceInput.fill(price);
  }

  async setBottleCost(cost: string): Promise<void> {
    await this.bottleCostInput.fill(cost);
  }

  async searchSpirits(text: string): Promise<void> {
    await this.spiritSearch.fill(text);
  }

  /** How many pixels the page scrolls sideways (0 or less means it fits the screen). */
  async horizontalOverflow(): Promise<number> {
    return this.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  }
}
