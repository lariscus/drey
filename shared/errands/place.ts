import type { FoundErrand } from './find';

/** Which errand he pressed: the line as he saw it, not a position, so a change of that line is a different errand. */
export interface ErrandPlace {
  readonly vaultId: string;
  readonly path: string;
  readonly line: string;
  readonly at: number;
  /** Among equal lines: which one, from 0, and how many there were. */
  readonly nth: number;
  readonly of: number;
}

const alike = (found: readonly FoundErrand[], { line, at }: Pick<FoundErrand, 'line' | 'at'>): readonly FoundErrand[] => found.filter((one) => one.line === line && one.at === at);

export function placeOf(note: Pick<ErrandPlace, 'vaultId' | 'path'>, found: readonly FoundErrand[], index: number): ErrandPlace {
  const errand = found[index]!;
  const equal = alike(found, errand);
  return { vaultId: note.vaultId, path: note.path, line: errand.line, at: errand.at, nth: equal.indexOf(errand), of: equal.length };
}

/** The places of all of them, in their order. */
export function placesOf(note: Pick<ErrandPlace, 'vaultId' | 'path'>, found: readonly FoundErrand[]): readonly ErrandPlace[] {
  const counts = new Map<string, number>();
  const placed = found.map(({ line, at }) => {
    const key = `${at} ${line}`;
    const nth = counts.get(key) ?? 0;
    counts.set(key, nth + 1);
    return { key, nth, line, at };
  });
  return placed.map(({ key, nth, line, at }) => ({ vaultId: note.vaultId, path: note.path, line, at, nth, of: counts.get(key)! }));
}

/** How many errands stand in lines equal to that of a place. */
export const equalTo = (found: readonly FoundErrand[], place: ErrandPlace): number => alike(found, place).length;

/** The errand of a place among those the note holds now. */
export function atPlace(found: readonly FoundErrand[], place: ErrandPlace): FoundErrand | null {
  const equal = alike(found, place);
  return equal.length === place.of ? (equal[place.nth] ?? null) : null;
}

/** A place as it came from the window, or null when it is none. */
export function parseErrandPlace(raw: unknown): ErrandPlace | null {
  const { vaultId, path, line, at, nth, of } = (raw ?? {}) as Record<string, unknown>;
  const counts = [at, nth, of].every((count) => typeof count === 'number' && Number.isInteger(count) && count >= 0);
  if (typeof vaultId !== 'string' || typeof path !== 'string' || typeof line !== 'string' || !counts) {
    return null;
  }
  return { vaultId, path, line, at: at as number, nth: nth as number, of: of as number };
}
