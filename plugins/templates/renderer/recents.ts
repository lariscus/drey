/** The last used templates, as the window's storage keeps them. */
const RECENT_KEY = 'drey.templates.recent';

export function readRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function writeRecent(list: readonly string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Private-mode / storage-disabled: a non-persisted session is fine.
  }
}

/** The paths after `from`, a file or folder, became `to`; the same array when none lay there. */
export function renamedPaths(paths: string[], from: string, to: string): string[] {
  const moved = paths.map((p) => (p === from || p.startsWith(`${from}/`) ? `${to}${p.slice(from.length)}` : p));
  return moved.some((p, i) => p !== paths[i]) ? moved : paths;
}
