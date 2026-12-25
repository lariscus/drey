/** Which one of equal passages a comment is on (ADR-0163): counted, for what is drawn and what a plugin hands over need not have the same offsets. */
import { reanchor, type ResolvedAnchor } from '../review';
import type { DocumentThread } from './types';

function placesOf(text: string, quote: string): readonly number[] {
  const places: number[] = [];
  for (let at = quote === '' ? -1 : text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    places.push(at);
  }
  return places;
}

/** The `occurrence` of the passage `quote` that begins at `from`: nothing to say where it stands once. */
export function occurrenceAt(text: string, quote: string, from: number): Pick<DocumentThread, 'occurrence'> {
  const places = placesOf(text, quote);
  const n = places.indexOf(from);
  return places.length < 2 || n < 0 ? {} : { occurrence: n + 1 };
}

/**
 * Where a comment on `quote` stands in `text` now. One of several equal passages that is no longer there is gone, not
 * found again at another one.
 */
export function placeOfPassage(text: string, { quote, occurrence }: Pick<DocumentThread, 'quote' | 'occurrence'>): ResolvedAnchor {
  if (occurrence === undefined) {
    return reanchor(text, { selected_text: quote });
  }
  const from = placesOf(text, quote)[occurrence - 1];
  return from === undefined ? { status: 'detached' } : { status: 'exact', from, to: from + quote.length };
}
