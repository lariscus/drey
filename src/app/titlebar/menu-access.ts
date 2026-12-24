/**
 * Access letters of the menu button's list: the first letter of
 * each top-level menu — F, E, S, V, H — as in a Windows menu bar.
 */

/** The access letter of a menu label: its first letter, lower-cased. */
export function accessKeyOf(label: string): string {
  return label.trim().charAt(0).toLowerCase();
}

/** The label split around its access letter, for the underline. */
export function splitAccessKey(label: string): { readonly key: string; readonly rest: string } {
  return { key: label.charAt(0), rest: label.slice(1) };
}

/** The menu a pressed key opens (Alt+F, or F inside the open list), or null. */
export function menuIdForAccessKey<T extends { readonly id: string; readonly label: string }>(
  key: string,
  menus: readonly T[],
): T['id'] | null {
  if (key.length !== 1) {
    return null;
  }
  const lower = key.toLowerCase();
  return menus.find((m) => accessKeyOf(m.label) === lower)?.id ?? null;
}
