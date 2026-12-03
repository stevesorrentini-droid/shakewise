/**
 * Opening the toolbar's tools (Import bottle list, Scan an invoice, + Add a bottle) from elsewhere,
 * such as an empty Inventory. The Calculator owns those dialogs and listens for this event.
 */
export const OPEN_TOOL_EVENT = 'shakewise:open-tool';

export type Tool = 'import' | 'scan' | 'add';

export function openTool(tool: Tool): void {
  window.dispatchEvent(new CustomEvent<Tool>(OPEN_TOOL_EVENT, { detail: tool }));
}
