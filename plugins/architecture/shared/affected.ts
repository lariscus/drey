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
  // An edge has a name and no file: where the plan says elsewhere which one of several it means, that one is meant here too.
  const startsOf = (name: string): readonly string[] => {
    const files = filesOf(map.named(name));
    const own = files.filter((file) => settled.has(file));
    return own.length > 0 ? own : files;
  };
  const spokenOf = new Set([...settled, ...edges.flatMap(({ from }) => startsOf(from))]);
  const found = [...changed.flatMap((item) => usersOf(map, item, spokenOf)), ...gone.flatMap((item) => usersOf(map, item, settled))];
  const own = [...new Map(found.map((one) => [`${one.uses}\n${one.file}\n${one.names.join()}`, one])).values()];
  const files = new Set(own.map(({ file }) => file));
  return { affected: own, others: new Set(affected.map(({ file }) => file).filter((file) => !files.has(file))).size };
}

const idsOf = (map: CodeMap, { target, file }: PlannedItem): readonly string[] => (isId(target) ? map.channelEnds(target) : map.named(ownerOf(target), file));

function usersOf(map: CodeMap, item: PlannedItem, without: ReadonlySet<string>): readonly Affected[] {
  const member = isId(item.target) ? null : memberOf(item.target);
  const isMeant = ({ name, how, answers = [] }: FoundWay): boolean =>
    isId(item.target) ? name === item.target : member === null || (how === 'channel' ? answers.includes(member) : name === member);
  const users = idsOf(map, item).flatMap((id) => [
    ...map.linksOf(id).flatMap(({ from, to, ways }) => {
      const names = ways.filter(isMeant);
      return to !== id || names.length === 0 ? [] : [{ from, uses: names.map(({ name }) => name).filter((name) => name !== '').slice(0, NAMED).join(', ') }];
    }),
    ...(item.target === ownerOf(item.target) && !isId(item.target) ? map.usersOf(id).map((from) => ({ from, uses: '' })) : []),
  ]);
  return users.flatMap(({ from, uses }) => {
    const { file, name, kind } = map.get(from);
    return without.has(file) ? [] : [{ file, names: kind === 'file' ? [] : [name], uses: uses === '' ? ownerOf(item.target) : uses }];
  });
}
