/**
 * Opening the toolbar's tools (Import bottle list, Scan an invoice, + Add a bottle) from elsewhere,
 * such as an empty Inventory. The Calculator owns those dialogs and listens for this event.
 */
export const OPEN_TOOL_EVENT = 'shakewise:open-tool';

export type Tool = 'import' | 'scan' | 'add';

/** "Batch" on a cocktail: open the Batches tab at that plan. */
export const OPEN_BATCH_EVENT = 'shakewise:open-batch';
export function openBatch(planId: string) {
  window.dispatchEvent(new CustomEvent<string>(OPEN_BATCH_EVENT, { detail: planId }));
}

export function openTool(tool: Tool): void {
  window.dispatchEvent(new CustomEvent<Tool>(OPEN_TOOL_EVENT, { detail: tool }));
}

/** A Today line: open the Inventory view, or a Costing tab. */
export const OPEN_PLACE_EVENT = 'shakewise:open-place';
export function openPlace(place: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_PLACE_EVENT, { detail: place }));
}

/** Search: open a bottle on its tab. */
export const OPEN_ITEM_EVENT = 'shakewise:open-item';
export function openItem(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_ITEM_EVENT, { detail: id }));
}

/** Search: open a cocktail (or house-made recipe) on the Cocktails tab. */
export const OPEN_COCKTAIL_EVENT = 'shakewise:open-cocktail';
export function openCocktail(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_COCKTAIL_EVENT, { detail: id }));
}
