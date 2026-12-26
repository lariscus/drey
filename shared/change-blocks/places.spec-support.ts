import { type ChangedPlace, placesBetween } from './index';

/** The visible places as short lines, for a spec to read. */
export function told(before: string, now: string): string[] {
  return visible(before, now).map((place) => {
    const where = place.table === null ? place.block : place.table.type === 'whole' ? `table (${place.table.reason})` : `table ${place.table.type}`;
    const cells = place.table?.type === 'row' && place.change === 'changed' ? place.table.cells.map((cell) => `${cell.before} => ${cell.now}`).join('; ') : null;
    return `${place.change} ${where}: ${cells ?? wordsOf(place, now)}`;
  });
}

export function visible(before: string, now: string): ChangedPlace[] {
  return placesBetween(before, now).filter((place) => !place.quiet);
}

function wordsOf(place: ChangedPlace, now: string): string {
  if (place.pieces !== null) {
    return place.pieces.map(({ kind, text }) => (kind === 'same' ? text : kind === 'removed' ? `{-${text}-}` : `{+${text}+}`)).join('');
  }
  return [place.old, now.slice(place.shown.from, place.shown.to)].filter((text) => text !== '').join(' => ');
}

/** Every place of one range replaced by its text before, last to first. */
export function allReplaced(now: string, places: readonly ChangedPlace[]): string {
  return [...places].reverse().reduce((text, place) => text.slice(0, place.from) + place.before + text.slice(place.to), now);
}

/** A row of numbers that looks random and is the same on every run. */
export function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) | 0;
    return ((state ^ (state >>> 13)) >>> 0) % below;
  };
}
