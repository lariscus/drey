import { isId, memberOf, ownerOf, type Affected, type CheckedChange, type PlannedItem } from '../../../shared/architecture-change';
import type { CodeMap, FoundWay } from './code-map';

/** Who uses what changes, and how many more only have to do with its component. */
export interface Users {
  readonly affected: readonly Affected[];
  readonly others: number;
}

/** So many of the members somebody uses are named. */
const NAMED = 2;

/**
 * The check knows which files use a component. The map knows which component calls which member, also over a channel: it
 * names those. A file without such a call is counted, as a call can be there that nobody could trace.
 */
export function usersOfChange(map: CodeMap, { changed, gone, edges, affected }: CheckedChange): Users {
  const named = (items: readonly PlannedItem[]): readonly string[] => items.flatMap((item) => idsOf(map, item));
  const filesOf = (ids: readonly string[]): readonly string[] => ids.map((id) => map.get(id).file);
  const settled = new Set(filesOf(named([...changed, ...gone])));
  // An edge can name no file: where the plan says elsewhere which one of several it means, that one is meant here too.
  const startsOf = (name: string, file = ''): readonly string[] => {
    const files = filesOf(map.named(name, file));
    const own = files.filter((file) => settled.has(file));
    return own.length > 0 ? own : files;
  };
  const spokenOf = new Set([...settled, ...edges.flatMap(({ from, fromFile }) => startsOf(from, fromFile))]);
  const found = [...changed.flatMap((item) => usersOf(map, item, spokenOf)), ...gone.flatMap((item) => usersOf(map, item, settled))];
  const own = [...new Map(found.map((one) => [`${one.uses}\n${one.file}\n${one.names.join()}`, one])).values()];
  const files = new Set(own.map(({ file }) => file));
  return { affected: own, others: new Set(affected.map(({ file }) => file).filter((file) => !files.has(file))).size };
}

interface Using {
  readonly from: string;
  readonly uses: readonly string[];
  readonly may: boolean;
}

const idsOf = (map: CodeMap, { target, file }: PlannedItem): readonly string[] => (isId(target) ? map.channelEnds(target) : map.named(ownerOf(target), file));

function usersOf(map: CodeMap, item: PlannedItem, without: ReadonlySet<string>): readonly Affected[] {
  const member = isId(item.target) ? null : memberOf(item.target);
  // Only a channel is taken from the lines of the map: of a call through an interface it shows the interface alone.
  const isMeant = ({ name, how, answers = [] }: FoundWay): boolean => (isId(item.target) ? name === item.target : how === 'channel' && (member === null || answers.includes(member)));
  const users = idsOf(map, item).flatMap((id): readonly Using[] => [
    ...map.linksOf(id).flatMap(({ from, to, ways }) => {
      const names = ways.filter(isMeant);
      return to !== id || names.length === 0 ? [] : [{ from, uses: names.map(({ name }) => name), may: false }];
    }),
    ...(isId(item.target) ? [] : callersOf(map, id, member)),
    ...(item.target === ownerOf(item.target) && !isId(item.target) ? map.usersOf(id).map((from) => ({ from, uses: [], may: false })) : []),
  ]);
  return users.flatMap(({ from, uses, may }) => {
    const { file, name, kind } = map.get(from);
    const named = uses.filter((one) => one !== '').slice(0, NAMED).join(', ');
    return without.has(file) ? [] : [{ file, names: kind === 'file' ? [] : [name], uses: named === '' ? ownerOf(item.target) : named, ...(may ? { may } : {}) }];
  });
}

/** Each caller once; one that means it for sure at one place is a sure one. */
function callersOf(map: CodeMap, id: string, member: string | null): readonly Using[] {
  const found = new Map<string, { readonly uses: Set<string>; may: boolean }>();
  for (const one of map.callsOf(id, member)) {
    const known = found.get(one.from) ?? { uses: new Set<string>(), may: true };
    known.uses.add(one.member);
    known.may &&= one.may;
    found.set(one.from, known);
  }
  return [...found].map(([from, { uses, may }]) => ({ from, uses: [...uses], may }));
}
