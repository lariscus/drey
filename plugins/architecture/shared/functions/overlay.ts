import { memberOf, movedIn, ownerOf, type CheckedChange, type PlannedEdge, type PlannedItem, type Standing } from '../../../../shared/architecture-change';
import type { Block, Connection, FunctionPicture, Mark, Pair } from './function-picture';

/** A planned change on the picture of a function. What the code has stays where it stands; what does not fit the code is not drawn as if it did. */

type Checked = { readonly standing: Standing };

const fits = ({ standing }: Checked): boolean => standing === 'agrees' || standing === 'unchecked';
/** A plan can say which file or folder it means. */
const isAt = ({ target, file }: Pick<PlannedItem, 'target' | 'file'>, { name, at }: Pick<Block, 'name' | 'at'>): boolean =>
  ownerOf(target) === name && (file === '' || at === null || at.file === file || at.file.startsWith(`${file}/`));

/** What the change does to a component of the code; null = nothing. A new connection changes the one it starts from. */
function markOf(change: CheckedChange, block: Block): Mark | null {
  const { changed, gone, edges } = change;
  const isWhole = gone.some((item) => memberOf(item.target) === null && isAt(item, block));
  if (isWhole && !movedIn(change.change).has(block.name)) {
    return 'goes';
  }
  const isTouched = isWhole || [...changed, ...gone, ...change.newMembers].some((item) => isAt(item, block)) || edges.some((edge) => fits(edge) && isAt({ target: edge.from, file: edge.fromFile ?? '' }, block));
  return isTouched ? 'changes' : null;
}

function connectionMark({ changed, gone }: CheckedChange, { from, to, member, label, reach, target }: Connection, goes: ReadonlySet<string> = new Set()): Mark | null {
  const isChannel = reach === 'ipc' || reach === 'ipc_tells';
  // A function is its own only member.
  const isMeant = (item: PlannedItem): boolean => (isChannel && item.target === label) || (isAt(item, { name: to, at: target }) && (memberOf(item.target) ?? to) === member);
  return goes.has(from) || goes.has(to) || gone.some(isMeant) ? 'goes' : changed.some(isMeant) ? 'changes' : null;
}

/** How much a change has to do with a picture: its components that stand there, and its connections that change; 0 = nothing. */
export function weightOn(change: CheckedChange, { blocks, connections }: FunctionPicture): number {
  const touched = blocks.filter((block) => markOf(change, block) !== null).length;
  return touched === 0 ? 0 : touched + servedBy(change, connections);
}

/** So many of the interfaces between these components change. */
export function servedBy(change: CheckedChange, connections: readonly Connection[]): number {
  return connections.filter((one) => connectionMark(change, one) !== null).length;
}

export interface Overlaid {
  readonly picture: FunctionPicture;
  /** Its components that the change does not touch and that do not use what changes. */
  readonly notAffected: readonly string[];
  /** What the change names and the picture does not show. */
  readonly elsewhere: readonly string[];
}

/** The picture with the change on it. A planned component gets the free place nearest to what it is connected with. */
export function pictureWith(picture: FunctionPicture, change: CheckedChange): Overlaid {
  const placed = placeNews(picture, change);
  const top = Math.min(0, ...placed.map(({ row }) => row));
  const wrong = [...change.newComponents.map(({ name, standing, folder }) => ({ target: name, file: folder, standing })), ...change.changed, ...change.gone].filter((one) => !fits(one));
  const known = picture.blocks.map((block): Block => {
    const mark = markOf(change, block);
    return { ...block, ...(mark === null ? {} : { mark }), ...(wrong.some((one) => isAt(one, block)) ? { isWrong: true } : {}) };
  });
  const blocks = [...known, ...placed].map((block) => ({ ...block, row: block.row - top }));
  const names = new Set(blocks.map(({ name }) => name));
  const goes = new Set(known.filter(({ mark }) => mark === 'goes').map(({ name }) => name));
  const planned = change.edges.filter((edge) => fits(edge) && blocks.some((block) => isAt({ target: edge.from, file: edge.fromFile ?? '' }, block)) && blocks.some((block) => isAt({ target: edge.to, file: edge.toFile ?? '' }, block))).map(plannedConnection);
  const marked = picture.connections.map((one): Connection => {
    const mark = connectionMark(change, one, goes);
    return mark === null ? one : { ...one, mark };
  });
  const connections = [...marked, ...planned];
  // Who calls what changes is affected, whatever else is known of it; who may call it is not known not to be.
  const calling = new Set(marked.filter(({ mark }) => mark !== undefined).map(({ from }) => from));
  const using = [...change.affected, ...(change.unsure ?? []).map(({ file, name }) => ({ file, names: name === null ? [] : [name] }))];
  const isBeside = ({ name, at }: Block): boolean => calling.has(name) || using.some(({ file, names: own }) => file === at?.file && (own.length === 0 || own.includes(name)));
  return {
    picture: { ...picture, blocks, connections, pairs: pairsWith(picture.pairs, connections, planned) },
    notAffected: known.filter((block) => block.mark === undefined && block.isWrong !== true && !isBeside(block)).map(({ name }) => name),
    elsewhere: [...new Set(namesOf(change))].filter((name) => !names.has(name) && !connections.some(({ label }) => label === name)),
  };
}

const namesOf = ({ newComponents, changed, gone, edges }: CheckedChange): readonly string[] => [
  ...newComponents.map(({ name }) => name),
  ...[...changed, ...gone].map(({ target }) => (/^[\p{L}\p{N}_$.]+$/u.test(target) ? ownerOf(target) : target)),
  ...edges.flatMap(({ from, to }) => [from, to]),
];

function placeNews(picture: FunctionPicture, { change, newComponents, edges }: CheckedChange): readonly Block[] {
  const moved = movedIn(change);
  const placed: Block[] = [];
  for (const one of newComponents) {
    const partners = edges.filter(fits).flatMap(({ from, to }) => (from === one.name ? [to] : to === one.name ? [from] : []));
    const taken = [...picture.blocks, ...placed];
    const lane = laneOf(picture, one.folder);
    if (fits(one) && lane >= 0 && !moved.has(one.name) && taken.some(({ name }) => partners.includes(name))) {
      const { column } = picture.lanes[lane]!;
      const rows = taken.filter((block) => picture.lanes[block.lane]!.column === column).map(({ row }) => row);
      placed.push(plannedBlock(one, lane, freeRow(rows, taken.filter(({ name }) => partners.includes(name)).map(({ row }) => row))));
    }
  }
  return placed;
}

/** The lane whose folder holds this one, the narrowest first; -1 = none does. */
function laneOf({ lanes }: FunctionPicture, folder: string): number {
  const holding = lanes.map((lane, at) => ({ at, length: `${folder}/`.startsWith(`${lane.folder}/`) ? lane.folder.length : -1 })).filter(({ length }) => length >= 0);
  return holding.sort((a, b) => b.length - a.length)[0]?.at ?? -1;
}

/** The row without a box nearest to the partners; one above the picture and one below it count too. */
function freeRow(taken: readonly number[], partners: readonly number[]): number {
  const free = Array.from({ length: Math.max(...taken) + 3 }, (_, i) => i - 1).filter((row) => !taken.includes(row));
  const far = (row: number): number => Math.min(...partners.map((other) => Math.abs(other - row)));
  return free.reduce((best, one) => (far(one) < far(best) ? one : best));
}

const plannedBlock = ({ name, decides, doesNotDecide }: CheckedChange['newComponents'][number], lane: number, row: number): Block => ({
  name,
  lane,
  row,
  standing: 'planned',
  decides,
  doesNotDecide,
  kind: 'other',
  at: null,
  lines: 0,
  members: [],
  outside: { uses: [], usedBy: [] },
  docLine: 0,
  listeners: [],
  mark: 'new',
});

const plannedConnection = ({ from, to, member }: PlannedEdge): Connection => ({
  id: `planned|${from}|${to}|${member}`,
  from,
  to,
  label: member === '' ? to : member,
  member,
  reach: 'direct',
  via: '',
  calls: [],
  target: null,
  shape: '',
  over: [],
  back: null,
  sentence: '',
  docLine: 0,
  mark: 'new',
});

/** A planned connection gets its line; on a line with several connections one the change marks gives the name. */
function pairsWith(pairs: readonly Pair[], connections: readonly Connection[], planned: readonly Connection[]): readonly Pair[] {
  const marked = new Set(connections.filter(({ mark }) => mark !== undefined).map(({ id }) => id));
  const byLine = new Map(pairs.map((pair) => [`${pair.from}>${pair.to}`, pair] as const));
  for (const { id, from, to } of planned) {
    const known = byLine.get(`${from}>${to}`);
    byLine.set(`${from}>${to}`, { from, to, connections: [...(known?.connections ?? []), id], onWay: true, onMainWay: true });
  }
  return [...byLine.values()].map((pair) => ({ ...pair, connections: [...pair.connections].sort((a, b) => Number(marked.has(b)) - Number(marked.has(a))) }));
}
