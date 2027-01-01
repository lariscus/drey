import { keyOfPlace, type TreeFacts } from '../../../../packages/code-facts/src/facts';
import type { CodeMap } from '../../shared/code-map';
import { PLUGINS, type ChosenLane, type GroupChoice, type PictureChoice } from '../../shared/functions/choice';
import { stepsOf, type Block, type Connection, type FunctionPicture, type Pair, type Place, type SideWay, type WayStep } from '../../shared/functions/function-picture';
import { Shapes } from '../../shared/functions/shapes';
import { Blocks, fileIn, type Found } from './blocks';
import { Connections, memberOf, nameIn, ownIn, plain, type FoundConnection } from './connections';
import { proveStep } from './prove-steps';

export interface ReadFacts {
  readonly facts: TreeFacts;
  readonly map: CodeMap;
  /** Made once for all pictures of a commit. */
  readonly shapes?: Shapes;
}

export interface ChosenPicture {
  readonly id: string;
  readonly group: GroupChoice;
  readonly choice: PictureChoice;
  readonly page: string | null;
  /** The text of the page; empty where there is none. */
  readonly pageText?: string;
}

/** Draws the picture of a function: looks up every chosen name in the facts, and finds all connections between them. */
export function drawFunction({ facts, map, shapes = new Shapes(facts) }: ReadFacts, { id, group, choice, page, pageText = '' }: ChosenPicture): FunctionPicture {
  const { name, sentence, lanes } = choice;
  const looked = new Map(lanes.flatMap((lane) => lane.blocks.flatMap((block) => (block === null ? [] : [[block, lookUp(map, block, lane)] as const]))));
  const keys = new Map([...looked].flatMap(([block, { key }]) => (key === null ? [] : [[block, key] as const])));
  const pluginLane = lanes.find(({ blocks }) => blocks.includes(PLUGINS) && looked.get(PLUGINS)?.standing === 'plugins');
  const finder = new Connections(facts, { keys, listeners: pluginLane === undefined ? null : { name: PLUGINS, folder: pluginLane.folder } });
  // That one creates the other says little about a function: it is drawn only where a person speaks of it.
  const written = new Set([...choice.labels, ...[...choice.way, ...choice.sideWays.flatMap(({ steps }) => steps)].map((step) => step.name)]);
  const connections = finder.find().filter(({ label }) => label !== 'constructor' || written.has(label)).map((one) => withTexts(one, { shapes, group, pageText }));
  const reader = new Blocks(facts, map, shapes);
  const inside = new Set(keys.values());
  const blocks = lanes.flatMap((lane, at) => lane.blocks.flatMap((block, row) => (block === null ? [] : [{ ...reader.blockOf(block, looked.get(block)!, inside), ...textOf(group, block), name: block, lane: at, row, docLine: lineOf(pageText, block) }])));
  const withListeners = blocks.map((block) => (block.standing === 'plugins' && pluginLane !== undefined ? { ...block, listeners: listenersOf(facts, pluginLane, new Set(connections.filter(({ reach }) => reach === 'registered').map(({ from, label }) => `${keys.get(from)}|${label}`))) } : block));
  const code = { blocks, connections, lookUp: finder, memberAt: (block: string, member: string) => memberAt(facts, keys.get(block), member) };
  const way = choice.way.map((step) => proveStep(step, code));
  const sideWays = choice.sideWays.map((side) => ({ name: side.name, steps: side.steps.map((step) => proveStep(step, code)) }));
  return {
    id,
    name,
    group: group.group,
    sentence,
    page,
    lanes: lanes.map(({ title, folder, column }) => ({ title, folder, column })),
    blocks: withListeners,
    connections,
    pairs: pairsOf(connections, { way, sideWays }, [...choice.labels, ...Object.keys(group.sentences)]),
    way,
    sideWays,
    leftOut: leftOut(facts, keys, stepsOf({ way, sideWays })),
  };
}

/** The component of a name: in the folder of its lane, else anywhere. A class or a function comes before a type of the same name. */
function lookUp(map: CodeMap, name: string, { folder }: ChosenLane): Found {
  if (name === PLUGINS && map.named(name).length === 0) {
    return { key: null, standing: 'plugins' };
  }
  const here = map.named(name, folder);
  const all = here.length > 0 ? here : map.named(name);
  const code = all.filter((key) => map.get(key).kind !== 'other');
  const [key, ...others] = code.length > 0 ? code : all;
  if (key === undefined || others.length > 0) {
    return { key: null, standing: key === undefined ? 'missing' : 'several' };
  }
  return { key, standing: here.length > 0 ? 'code' : 'elsewhere' };
}

/** The line of a page that speaks of a name, from 1; 0 = none does. */
function lineOf(page: string, name: string): number {
  if (name === '') {
    return 0;
  }
  const isPart = /[\p{L}\p{N}_$]/u;
  const has = (line: string): boolean => {
    for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
      if (!isPart.test(line[at - 1] ?? '') && !isPart.test(line[at + name.length] ?? '')) {
        return true;
      }
    }
    return false;
  };
  return page.split('\n').findIndex(has) + 1;
}

function withTexts(one: FoundConnection, { shapes, group, pageText }: { readonly shapes: Shapes; readonly group: GroupChoice; readonly pageText: string }): Connection {
  const own = one.reach === 'registered' ? { over: [], back: null } : shapes.of(one.shape, one.target?.file ?? '');
  return { ...one, ...own, sentence: ownIn(group.sentences, one.label) ?? '', docLine: lineOf(pageText, one.label) };
}

const textOf = ({ blocks }: GroupChoice, name: string): Pick<Block, 'decides' | 'doesNotDecide'> => (Object.hasOwn(blocks, name) ? blocks[name]! : { decides: '', doesNotDecide: '' });

/** Who in the folder of the lane handed something over to be called back, by the folder below it. */
function listenersOf({ listening }: TreeFacts, { folder }: ChosenLane, shown: ReadonlySet<string>): Block['listeners'] {
  return listening
    .filter(({ key, by }) => shown.has(`${key}|${by}`))
    .flatMap(({ by, places }) => places.filter(({ file }) => file.startsWith(`${folder}/`)).map(({ file, line }) => ({ name: file.slice(folder.length + 1).split('/')[0]!, to: by, at: { file, line } })));
}

function memberAt(facts: TreeFacts, key: string | undefined, member: string): Place | null {
  const place = key === undefined ? undefined : facts.places[key];
  if (key === undefined || place === undefined) {
    return null;
  }
  const own = Object.entries(place.members ?? {}).find(([name]) => plain(name) === member);
  if (own !== undefined) {
    return { file: own[1].file ?? fileIn(key), line: own[1].line };
  }
  const isThere = nameIn(key) === member || Object.keys(facts.declarations[key]!.members).some((name) => plain(name) === member);
  return isThere ? { file: fileIn(key), line: place.line } : null;
}

/** One line for each two components, named after what the main way does there first, then the side ways, then what was written about. */
function pairsOf(connections: readonly Connection[], { way, sideWays }: { readonly way: readonly WayStep[]; readonly sideWays: readonly SideWay[] }, written: readonly string[]): readonly Pair[] {
  const taken = stepsOf({ way, sideWays }).map(({ connection }) => connection);
  const main = new Set(way.map(({ connection }) => connection));
  const rank = ({ id, label }: Connection): number => {
    const [step, word] = [taken.indexOf(id), written.indexOf(label)];
    return step >= 0 ? step : taken.length + (word >= 0 ? word : written.length);
  };
  const groups = new Map<string, Connection[]>();
  for (const connection of connections) {
    const key = `${connection.from}|${connection.to}`;
    groups.set(key, [...(groups.get(key) ?? []), connection]);
  }
  return [...groups.values()].map((group) => {
    const ids = [...group].sort((a, b) => rank(a) - rank(b) || b.calls.length - a.calls.length).map(({ id }) => id);
    return { from: group[0]!.from, to: group[0]!.to, connections: ids, onWay: ids.some((id) => taken.includes(id)), onMainWay: ids.some((id) => main.has(id)) };
  });
}

/** Classes outside the picture that the members of the ways call, the most used first. */
function leftOut(facts: TreeFacts, keys: ReadonlyMap<string, string>, steps: readonly WayStep[]): readonly string[] {
  const inside = new Set(keys.values());
  const members = new Set(steps.map(({ from, member }) => `${keys.get(from) ?? ''}.${member}`));
  const counts = Object.entries(facts.calls)
    .filter(([key]) => !inside.has(key) && facts.declarations[key]?.kind === 'class')
    .map(([key, uses]) => ({ key, n: Object.values(uses).flat().filter((use) => use.how === 'call' && members.has(`${keyOfPlace(use) ?? use.file}.${memberOf(use)}`)).length }));
  return counts.filter(({ n }) => n > 0).sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1)).map(({ key }) => nameIn(key));
}
