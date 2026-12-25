import { markOf, type Connection, type FunctionPicture, type Pair, type WayStep } from './function-picture';
import type { Route } from './lines';

/** What is picked in the picture of a function, or in the list beside it. */
export type Chosen = { readonly kind: 'block'; readonly name: string } | { readonly kind: 'connection'; readonly id: string } | { readonly kind: 'member'; readonly name: string } | { readonly kind: 'step'; readonly sideWay: number | null; readonly at: number };

/** The picture of a function as somebody looks at it. */
export interface Shown {
  readonly picture: FunctionPicture;
  readonly chosen: Chosen | null;
  /** The component that is shown from the inside; null = the picture of the function. */
  readonly inside: string | null;
  /** The side way that is open in the list; it is drawn in any case. */
  readonly sideWay: number | null;
  readonly numbers: boolean;
  /** The connections of all side ways. */
  readonly sides: boolean;
  /** Every connection that was found, not only those of the ways. */
  readonly all: boolean;
  /** The list of all calls is open. */
  readonly calls: boolean;
}

/** With more lines than this, the side ways wait until somebody asks for them: a picture nobody can read says nothing. */
const MOST_LINES = 12;

/** How a picture is shown at first. */
export const atFirst = (picture: FunctionPicture, numbers: boolean): Shown => ({
  picture,
  chosen: null,
  inside: null,
  sideWay: null,
  numbers,
  sides: picture.pairs.filter(({ onWay }) => onWay).length <= MOST_LINES,
  all: false,
  calls: false,
});

/** The pairs that are drawn: the main way, what was added to it, and always what is picked and what a change marks. */
export function drawnPairs({ picture: { pairs, connections, way, sideWays }, chosen, all, sides, sideWay }: Shown): readonly Pair[] {
  const open = new Set(sideWay === null ? [] : sideWays[sideWay]?.steps.map(({ connection }) => connection));
  const isPicked = (pair: Pair): boolean => pair.connections.some((id) => open.has(id) || (chosen?.kind === 'connection' && chosen.id === id));
  const marked = new Set(connections.flatMap(({ id, mark }) => (mark === undefined ? [] : [id])));
  return pairs.filter((pair) => all || way.length === 0 || pair.onMainWay || (sides && pair.onWay) || isPicked(pair) || pair.connections.some((id) => marked.has(id)));
}

/** So many numbers fit on a label. */
const MOST = 3;

/** The numbers of the main way, and the letters of the side way that is open, for the steps that `is` holds for. */
function marksOf({ picture: { way, sideWays }, sideWay, numbers }: Shown, is: (step: WayStep) => boolean): string | null {
  const marks = (steps: readonly WayStep[], side: number | null): readonly string[] => steps.flatMap((step, at) => (step.at !== null && is(step) ? [markOf(side, at)] : []));
  const all = numbers ? [...(sideWay === null ? [] : marks(sideWays[sideWay]?.steps ?? [], sideWay)), ...marks(way, null)] : [];
  return all.length === 0 ? null : `${all.slice(0, MOST).join(' ')}${all.length > MOST ? ' …' : ''}`;
}

export const marksOnLine = (shown: Shown, pair: Pair): string | null => marksOf(shown, ({ connection }) => connection !== null && pair.connections.includes(connection));
export const marksOnBox = (shown: Shown, name: string): string | null => marksOf(shown, ({ from, to }) => to === null && from === name);

export function chosenStep({ picture: { way, sideWays }, chosen }: Shown): WayStep | null {
  if (chosen?.kind !== 'step') {
    return null;
  }
  return (chosen.sideWay === null ? way : sideWays[chosen.sideWay]?.steps)?.[chosen.at] ?? null;
}

/** How a line is drawn: the picked one, then the main way and the side way that is open, then the rest. */
export function toneOf(shown: Shown, pair: Pair): 'lit' | 'way' | 'weak' {
  const { chosen, sideWay, picture } = shown;
  const has = (id: string | null | undefined): boolean => typeof id === 'string' && pair.connections.includes(id);
  if (has(chosenStep(shown)?.connection) || (chosen?.kind === 'connection' && has(chosen.id))) {
    return 'lit';
  }
  const open = sideWay === null ? [] : (picture.sideWays[sideWay]?.steps ?? []);
  return pair.onMainWay || picture.way.length === 0 || open.some(({ connection }) => has(connection)) ? 'way' : 'weak';
}

/** `onNoteSaved` of `save.onNoteSaved`: the panel has the whole name. */
export const shortLabel = ({ label, reach }: Connection): string => (reach === 'registered' ? label.slice(label.lastIndexOf('.') + 1) : label);

export const pairId = ({ from, to }: Pair): string => `${from}>${to}`;

/** The connection that names the line of a pair. */
export const firstOf = ({ connections: [first] }: Pair, { connections }: FunctionPicture): Connection => connections.find(({ id }) => id === first)!;

/** Under the name of a line stands what a change does to it, else how it is reached, unless by one plain call. What is new is dashed and says no more. */
export const hasSecondLine = ({ connections }: Pair, first: Connection): boolean => (first.mark !== undefined ? first.mark !== 'new' : first.reach !== 'direct' || connections.length > 1);

/** The lines to draw, for `layOut`. */
export const routesOf = (shown: Shown): readonly Route[] =>
  drawnPairs(shown).map((pair) => {
    const first = firstOf(pair, shown.picture);
    return { id: pairId(pair), from: pair.from, to: pair.to, text: shortLabel(first), second: hasSecondLine(pair, first), strong: pair.onMainWay, numbered: pair.onMainWay, tone: toneOf(shown, pair), ...(first.mark === undefined ? {} : { mark: first.mark }) };
  });
