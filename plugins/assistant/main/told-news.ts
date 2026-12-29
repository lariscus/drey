/** What the books of Pia's own speech say of an occasion: which it is, and the turn that said it (`plugin-news.ts`). */
import type { AbilityNewsSaid } from '../../../shared/plugin-api';

export const occasionOf = ({ id, key }: Pick<AbilityNewsSaid, 'id' | 'key'>): string => JSON.stringify([id, key]);

/** A list as one of the books keeps it; the file may have been written by anybody. */
export function partsOf(text: string): readonly unknown[] {
  try {
    const parts: unknown = JSON.parse(text);
    return Array.isArray(parts) ? parts : [];
  } catch {
    return [];
  }
}

/** An occasion that was said, with the turn that said it. */
export interface Told {
  readonly occasion: string;
  readonly chat: unknown;
  readonly at: unknown;
}

export const toldEntry = (item: Pick<AbilityNewsSaid, 'id' | 'key'>, chat: string, at: string): string => JSON.stringify([occasionOf(item), chat, at]);
export function toldOf(entry: string): Told {
  const [occasion, chat, at] = partsOf(entry);
  return { occasion: String(occasion), chat, at };
}
export const thingOfTold = (told: Told): unknown => partsOf(told.occasion)[0];
