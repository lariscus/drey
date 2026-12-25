import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import type { Connection, FunctionPicture, Pair, Place, WayStep } from '../../shared/functions/function-picture';
import { markOf } from '../../shared/functions/function-picture';

/** What is picked in the picture of a function, or in the list beside it. */
export type Chosen = { readonly kind: 'block'; readonly name: string } | { readonly kind: 'connection'; readonly id: string } | { readonly kind: 'step'; readonly sideWay: number | null; readonly at: number };

/** The picture of a function as it is on screen. */
export interface Shown {
  readonly picture: FunctionPicture;
  readonly chosen: Chosen | null;
  /** The side way that is open in the list. */
  readonly sideWay: number | null;
  readonly numbers: boolean;
  /** Every connection that was found, not only those of the ways. */
  readonly all: boolean;
}

/** What the parts of the picture can do. */
export interface Acts {
  readonly api: DreyPluginApi;
  show(change: Partial<Omit<Shown, 'picture'>>): void;
  open(place: Place): void;
  /** Why a file cannot be opened; null = it can. */
  closed(file: string): string | null;
  /** The file lies in the folder in another state than the picture was read from. */
  isEdited(file: string): boolean;
  /** The picture of a component with who uses it and what it uses. */
  showComponent(id: string): void;
}

export const fileName = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

/** The pairs that are drawn: those of the ways or all, and always the one that is picked. */
export const drawnPairs = ({ picture: { pairs, way }, chosen, all }: Shown): readonly Pair[] =>
  pairs.filter((pair) => all || way.length === 0 || pair.onWay || (chosen?.kind === 'connection' && pair.connections.includes(chosen.id)));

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

export const reachText = ({ i18n }: DreyPluginApi, { reach }: Connection): string => i18n.t(`architecture.reach.${reach}`);
