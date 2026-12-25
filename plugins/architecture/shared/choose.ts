import type { CodeMap, FoundLink } from './code-map';
import { folderOf, type Component, type How, type Link, type Mark, type Picture, type Rest, type Side, type Way } from './picture';
import { inCode, type Subject } from './subject';

/** So many components are drawn at most. */
export const MOST = 20;
/** So many of them at one side of the middle. */
const MOST_AT_SIDE = 9;
/** A component whose ways the reader can see at a glance gets at least this many neighbours, however full the middle is. */
const LEAST_NEIGHBOURS = 6;

interface Neighbour {
  readonly name: string;
  readonly id: string;
  readonly side: Side;
  readonly links: readonly FoundLink[];
  /** The components of the middle it is connected with. */
  readonly partners: ReadonlySet<string>;
  readonly touched: boolean;
  readonly score: number;
}

const HOWS: readonly How[] = ['member', 'channel', 'calls', 'creates', 'hands_on', 'uses'];

/**
 * The components a picture is about with their direct neighbours: who uses them at the left, what they use at the right.
 * Where there are too many, those stay that a change touches, then turn by turn the ones that say most about each
 * component. Everything else is counted by its folder, never dropped without a word.
 */
export function pictureOf(map: CodeMap | null, subject: Subject): Picture {
  const middle = inOrder(map, subject, subject.components.slice(0, MOST));
  const links = middle.length === 0 ? [] : linksWithin(map, middle, subject);
  const noRoom = subject.components.slice(MOST).map(({ name }) => name);
  if (map === null) {
    return { middle, left: [], right: [], links, rest: [], noRoom };
  }
  const all = neighboursOf(map, middle, subject);
  const drawn = choose(all, middle, Math.max(LEAST_NEIGHBOURS, MOST - middle.length));
  const at = (side: Side): readonly Component[] => drawn.filter((one) => one.side === side).map(({ id }) => inCode(map, id, null));
  return {
    middle,
    left: at('left'),
    right: at('right'),
    links: [...links, ...drawn.flatMap(({ links: own }) => own.map((link) => markedLink(link, subject)))],
    rest: restOf(map, all.filter((one) => !drawn.includes(one))),
    noRoom,
  };
}

/** Who calls stands above what it calls, as far as that goes; what belongs to one folder stays together. */
function inOrder(map: CodeMap | null, { planned }: Subject, components: readonly Component[]): readonly Component[] {
  const ids = new Set(components.map(({ id }) => id));
  const above = new Map<string, Set<string>>(components.map(({ id }) => [id, new Set()]));
  const found = map === null ? [] : components.flatMap(({ id }) => map.linksOf(id));
  for (const { from, to } of [...found, ...planned]) {
    if (from !== to && ids.has(from) && ids.has(to)) {
      above.get(to)!.add(from);
    }
  }
  const placed: Component[] = [];
  const open = [...components];
  while (open.length > 0) {
    const waits = ({ id }: Component): number => [...above.get(id)!].filter((other) => open.some((one) => one.id === other)).length;
    const last = placed.at(-1);
    const near = (one: Component): number => (last === undefined ? 0 : (one.folder === last.folder ? 0 : 1) + (above.get(one.id)!.has(last.id) ? 0 : 0.5));
    const next = open.reduce((best, one) => (waits(one) - waits(best) || near(one) - near(best)) < 0 ? one : best);
    placed.push(next);
    open.splice(open.indexOf(next), 1);
  }
  const size = (folder: string): number => placed.filter((one) => one.folder === folder).length;
  const folders = [...new Set(placed.map(({ folder }) => folder))].sort((a, b) => size(b) - size(a));
  return folders.flatMap((folder) => placed.filter((one) => one.folder === folder));
}

function linksWithin(map: CodeMap | null, middle: readonly Component[], subject: Subject): readonly Link[] {
  const ids = new Set(middle.map(({ id }) => id));
  const found = map === null ? [] : middle.flatMap(({ id }) => map.linksOf(id).filter(({ from, to }) => from === id && ids.has(to)));
  const links = new Map(found.map((link) => [`${link.from}>${link.to}`, markedLink(link, subject)]));
  for (const { from, to, member } of subject.planned.filter((one) => ids.has(one.from) && ids.has(one.to))) {
    links.set(`${from}>${to}`, withPlanned(links.get(`${from}>${to}`), { from, to, member }));
  }
  return [...links.values()];
}

/** A planned way that is in the code by now is nothing special any more. */
function withPlanned(link: Link | undefined, { from, to, member }: Subject['planned'][number]): Link {
  if (link !== undefined && (member === '' || link.ways.some(({ name }) => name === member))) {
    return link;
  }
  const way: Way = { name: member, how: member === '' ? 'uses' : 'member', via: null, mark: 'new' };
  return { from, to, ways: [way, ...(link?.ways ?? [])], planned: link === undefined };
}

function markedLink({ from, to, ways }: FoundLink, { marked }: Subject): Link {
  const markOf = ({ name, how, answers = [] }: FoundLink['ways'][number]): Mark | null =>
    marked.find((one) => (how === 'channel' ? (one.owner === '' ? one.name === name : one.owner === to && answers.includes(one.name)) : one.owner === to && one.name === name))?.mark ?? null;
  const own = ways.map((way) => ({ way, mark: markOf(way) }));
  own.sort((a, b) => Number(b.mark !== null) - Number(a.mark !== null) || HOWS.indexOf(a.way.how) - HOWS.indexOf(b.way.how) || b.way.times - a.way.times || a.way.name.localeCompare(b.way.name));
  return { from, to, planned: false, ways: own.map(({ way: { name, how, via }, mark }) => ({ name, how, via, mark })) };
}

function neighboursOf(map: CodeMap, middle: readonly Component[], subject: Subject): readonly Neighbour[] {
  const ids = new Set(middle.map(({ id }) => id));
  const links = new Map<string, FoundLink[]>();
  const add = (id: string, link: FoundLink): void => void links.set(id, [...(links.get(id) ?? []), link]);
  for (const { id, standing } of middle) {
    if (standing === 'code') {
      map.linksOf(id).forEach((link) => (link.from === id ? !ids.has(link.to) && add(link.to, link) : !ids.has(link.from) && add(link.from, link)));
      map.usersOf(id).filter((user) => !ids.has(user)).forEach((user) => add(user, { from: user, to: id, ways: [{ name: '', how: 'uses', via: null, times: 1 }] }));
    }
  }
  // A planned connection to a component that is there already.
  for (const { from, to, member } of subject.planned.filter((one) => ids.has(one.from) && !ids.has(one.to))) {
    add(to, { from, to, ways: [{ name: member, how: member === '' ? 'uses' : 'member', via: null, times: 1 }] });
  }
  return [...links].map(([id, own]) => neighbour(map, id, own, subject)).sort((a, b) => Number(b.touched) - Number(a.touched) || b.score - a.score || a.id.localeCompare(b.id));
}

/** A file that only hands on what others export says nothing about who uses it. */
const ONLY_HANDS_ON = /^index\.[cm]?[jt]sx?$/;

function neighbour(map: CodeMap, id: string, links: readonly FoundLink[], subject: Subject): Neighbour {
  const ins = links.filter(({ from }) => from === id);
  const outs = links.filter(({ to }) => to === id);
  const times = (own: readonly FoundLink[]): number => own.reduce((sum, { ways }) => sum + ways.reduce((all, way) => all + way.times, 0), 0);
  const partners = new Set(links.map(({ from, to }) => (from === id ? to : from)));
  const isPlanned = (link: FoundLink): boolean => subject.planned.some(({ from, to }) => from === link.from && to === link.to);
  const touched = links.some((link) => isPlanned(link) || markedLink(link, subject).ways.some(({ mark }) => mark !== null));
  const { kind, name } = map.get(id);
  const isOnlyUse = links.every(({ ways }) => ways.every(({ how }) => how === 'uses'));
  const isError = name.endsWith('Error');
  const weight = (kind === 'class' && !isError ? 14 : kind === 'function' ? 4 : 2) - (isOnlyUse ? 6 : 0);
  // What everybody uses says little about these.
  const rare = outs.length === 0 ? 0 : 8 / Math.sqrt(Math.max(1, map.callersOf(id)));
  return { id, name, side: times(ins) >= times(outs) ? 'left' : 'right', links, partners, touched, score: weight + rare + partners.size * 3 + Math.min(4, times(links)) };
}

/** All it does here is one half of a channel, and the picture shows the channel. */
const isOnlyHalf = ({ links }: Neighbour): boolean => links.every(({ ways }) => ways.every(({ isHalf }) => isHalf === true));

/** What a change touches first, then for each component of the middle in turn its best one at each side. */
function choose(all: readonly Neighbour[], middle: readonly Component[], most: number): readonly Neighbour[] {
  const drawn = new Set<Neighbour>();
  const hasRoom = ({ side }: Neighbour): boolean => drawn.size < most && [...drawn].filter((one) => one.side === side).length < MOST_AT_SIDE;
  const take = (one: Neighbour | undefined): boolean => one !== undefined && hasRoom(one) && drawn.add(one).size > 0;
  all.filter((one) => one.touched && !isOnlyHalf(one)).forEach(take);
  const others = all.filter((one) => !ONLY_HANDS_ON.test(one.name) && !isOnlyHalf(one));
  const turns = (['left', 'right'] as const).flatMap((side) => middle.map(({ id }) => ({ id, side })));
  let isMoving = true;
  while (isMoving) {
    isMoving = turns.map(({ id, side }) => take(others.find((one) => one.side === side && one.partners.has(id) && !drawn.has(one)))).some(Boolean);
  }
  return all.filter((one) => drawn.has(one));
}

function restOf(map: CodeMap, left: readonly Neighbour[]): readonly Rest[] {
  const groups = new Map<string, Rest>();
  for (const { id, side } of left) {
    const { name, file } = map.get(id);
    const folder = folderOf(file);
    const group = groups.get(`${side}|${folder}`);
    groups.set(`${side}|${folder}`, { side, folder, names: [...(group?.names ?? []), { id, name, file }] });
  }
  return [...groups.values()].sort((a, b) => b.names.length - a.names.length || a.folder.localeCompare(b.folder));
}
