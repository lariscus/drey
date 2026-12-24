/** Specs' window storage in memory; `refuse`: a write of a text longer than that throws, as a full storage does. */
import type { DraftStorage } from './draft-disk';

export function memoryStorage(refuse = Infinity): DraftStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > refuse) {
        throw new Error('quota'); // i18n-ignore: spec data, never on screen
      }
      items.set(key, value);
    },
    removeItem: (key) => void items.delete(key),
  };
}
