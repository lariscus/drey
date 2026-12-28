/**
 * A thing of an ability (ADR-0204) as one line: `<ability id>::<thing id>`, what a chat note's `about:` holds. The signs
 * of the thing's id that the note's reader would take for its own are written as `%22`.
 */
export interface ThingRef {
  readonly ability: string;
  readonly id: string;
}

const RESERVED = /[%"\\\p{Cc}\p{Zl}\p{Zp}]/gu;

export const keyOfThing = ({ ability, id }: ThingRef): string => `${ability}::${id.replace(RESERVED, encodeURIComponent)}`;

/** Null: the line names no thing. */
export function thingOfKey(key: string): ThingRef | null {
  const at = key.indexOf('::');
  if (at <= 0 || at + 2 === key.length) {
    return null;
  }
  try {
    return { ability: key.slice(0, at), id: decodeURIComponent(key.slice(at + 2)) };
  } catch {
    return null;
  }
}
