/**
 * What grows by itself after it was drawn: the row of a ticket, once its title is read. `grew` hears it, but not what the
 * reader opened with a click, until `drawn` says that something new came.
 */
export function watchGrowth(column: HTMLElement, grew: () => void): { readonly drawn: () => void; readonly stop: () => void } {
  let opened = false;
  column.addEventListener('click', () => (opened = true), true);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => opened || grew());
  observer?.observe(column);
  return { drawn: () => (opened = false), stop: () => observer?.disconnect() };
}
