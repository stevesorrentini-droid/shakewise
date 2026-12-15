/**
 * "Something was filed": an invoice saved, a sales report used, waste logged. Screens that add up
 * history (Inventory's summary, a count's variance, Invoices & sales) load again when it fires, so a
 * new upload shows without reloading the page.
 */
import { useEffect, useState } from 'react';

const EVENT = 'shakewise:history-changed';

export function historyChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** A number that goes up each time something is filed: put it in an effect's dependencies. */
export function useHistoryVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(EVENT, bump);
    return () => window.removeEventListener(EVENT, bump);
  }, []);
  return version;
}
