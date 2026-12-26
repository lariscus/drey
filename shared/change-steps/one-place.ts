/**
 * Taking back one place of a change. The places are cut by paragraph and table row, the typing of the owner by line, so
 * a place can hold a line that belongs to its neighbour as well, or that he wrote. Nothing of that goes unasked.
 */
import { placesBetween, withoutPlace } from '../change-blocks';
import type { Clash } from './take-back';

/** The texts an Undo is about: before the change with his typing in it, as the change left it, and now. */
export interface PlaceTexts {
  readonly before: string;
  readonly after: string;
  readonly now: string;
}

/**
 * The text of now without the place `id`; null when there is no such place. A line that would go with it although a
 * neighbouring place brings it back, or stand there twice because a neighbouring place still holds it, takes that place
 * along: where the change had joined two paragraphs, or moved one, both ends of it go together.
 */
export function placeTakenBack(texts: PlaceTexts, id: string): string | null {
  let text = withoutPlace(texts.before, texts.now, id);
  while (text !== null) {
    const more = withNeighbour(texts, text);
    if (more === null) {
      break;
    }
    text = more;
  }
  return text;
}

/** `text` with one more place taken back, a neighbour that holds a line that is off; null when there is none. A lost line counts before a doubled one. */
function withNeighbour(texts: PlaceTexts, text: string): string | null {
  const lost = lostLines(texts, text);
  const off = lost.length > 0 ? lost : doubledLines(texts, text);
  if (off.length === 0) {
    return null;
  }
  for (const place of placesBetween(texts.before, text)) {
    const holds = linesOf(`${place.old}\n${text.slice(place.from, place.to)}`).some((line) => off.includes(line));
    const more = holds ? withoutPlace(texts.before, text, place.id) : null;
    const left = more === null ? off : lostLines(texts, more);
    if (more !== null && left.length <= lost.length && (left.length < lost.length || doubledLines(texts, more).length < doubledLines(texts, text).length)) {
      return more;
    }
  }
  return null;
}

/** The lines of now that `text` has not any more though the change did not bring them: those that stood there before it, and his own. */
export function lostLines({ before, after, now }: PlaceTexts, text: string): string[] {
  const [was, model, left] = [countsOf(before), countsOf(after), countsOf(text)];
  return [...countsOf(now)].flatMap(([line, count]) => {
    const his = count - (model.get(line) ?? 0);
    const stays = Math.max(his, Math.min(count, was.get(line) ?? 0));
    return (left.get(line) ?? 0) < stays ? [line] : [];
  });
}

/** The lines that stand in `text` more often than before the change and than now. */
function doubledLines({ before, now }: PlaceTexts, text: string): string[] {
  const [was, is] = [countsOf(before), countsOf(now)];
  return [...countsOf(text)].flatMap(([line, count]) => (count > Math.max(was.get(line) ?? 0, is.get(line) ?? 0) ? [line] : []));
}

/** The stretch of whole lines in which the two texts differ, as a question about it: what stands there, and what would. */
export function stretchOf(now: string, text: string): Clash {
  const [mine, other] = [now.split('\n'), text.split('\n')];
  const shorter = Math.min(mine.length, other.length);
  let above = 0;
  while (above < shorter && mine[above] === other[above]) {
    above++;
  }
  let below = 0;
  while (below < shorter - above && mine[mine.length - 1 - below] === other[other.length - 1 - below]) {
    below++;
  }
  const from = mine.slice(0, above).reduce((sum, line) => sum + line.length + 1, 0);
  const here = mine.slice(above, mine.length - below).join('\n');
  return { from: Math.min(from, now.length), to: Math.min(from, now.length) + here.length, now: here, before: other.slice(above, other.length - below).join('\n') };
}

type Counts = Map<string, number>;

function countsOf(text: string): Counts {
  const counts: Counts = new Map();
  for (const line of linesOf(text)) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return counts;
}

/** The lines that hold text, without what a list or a table gives them: their number and the padding. */
function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*\d+[.)]\s/, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
}
