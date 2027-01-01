import path from 'node:path';
import type { ComparedTrees, FilePlace, NewAbility, TreeChange, Unread } from './change';
import { DeclarationDiff } from './declaration-changes';
import { decisionChanges, formatChanges, gonePackages, newPackages } from './document-changes';
import { newEdges } from './edge-changes';
import { own, type Ability, type ImportGap, type TreeFacts } from './facts';
import { PartMap } from './part-map';
import { isForeignFile } from './foreign-files';
import { isExcludedCode, isProductFile, isTestFile, isUnreadCode } from './tree-files';

/** A file under its old and its new name, as git saw it. */
export type Rename = readonly [before: string, after: string];

/** What git says of two trees. */
export interface GitChange {
  readonly renames: readonly Rename[];
  /** Every file that is new, gone or changed, those nobody reads included. */
  readonly paths: readonly string[];
}

const without = (names: Iterable<string>, known: ReadonlySet<string>): string[] => [...new Set(names)].filter((name) => !known.has(name)).sort();

function newAbilities(before: TreeFacts, after: TreeFacts, map: PartMap, nowAt: (file: string) => string): NewAbility[] {
  const read = (entry: string): [string, Ability] => [entry.slice(0, entry.lastIndexOf('|')), entry.slice(entry.lastIndexOf('|') + 1) as Ability];
  const old = before.abilities.map(read).map(([file, ability]) => [nowAt(file), ability] as const);
  const files = new Set(old.map((entry) => entry.join('|')));
  const regionsOf = ({ files: all }: TreeFacts): ReadonlySet<string> => new Set(Object.keys(all).map((file) => map.region(file)));
  const [oldRegions, regionsNow] = [regionsOf(before), regionsOf(after)];
  // A file that moves takes its ability into a region that had none. A region that only got another name had it.
  const isRenamed = (from: string, to: string): boolean => !regionsNow.has(from) && !oldRegions.has(to);
  const regions = new Set(before.abilities.map(read).flatMap(([file, ability]) => {
    const [from, to] = [map.region(file), map.region(nowAt(file))];
    return [from, ...(isRenamed(from, to) ? [to] : [])].map((region) => `${region}|${ability}`);
  }));
  return after.abilities.map((entry) => [entry, ...read(entry)] as const).map(([entry, file, ability]) => ({ entry, file, ability, first: !regions.has(`${map.region(file)}|${ability}`) }))
    .filter(({ entry, first }) => first || !files.has(entry)).map(({ file, ability, first }) => ({ file, ability, first }));
}

function changedFiles(before: TreeFacts, after: TreeFacts): string[] {
  const all = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
  return [...all].filter((file) => own(before.files, file) !== own(after.files, file)).sort();
}

/** The gaps that are new, and those the same file had before. A second one of the same text is new. */
function importGaps(before: TreeFacts, after: TreeFacts): { readonly fresh: readonly ImportGap[]; readonly known: readonly ImportGap[] } {
  const keyOf = ({ file, name, to, computed }: ImportGap): string => JSON.stringify([file, name, to, computed === true]);
  const had = new Map<string, number>();
  before.gaps.imports.forEach((gap) => had.set(keyOf(gap), (had.get(keyOf(gap)) ?? 0) + 1));
  const [fresh, known]: [ImportGap[], ImportGap[]] = [[], []];
  for (const gap of after.gaps.imports) {
    const left = had.get(keyOf(gap)) ?? 0;
    had.set(keyOf(gap), left - 1);
    (left > 0 ? known : fresh).push(gap);
  }
  return { fresh, known };
}

/** Whether a file is a test, or lies beside one, that the product imports: then it is none. */
function takenTests({ gaps }: TreeFacts): (file: string) => boolean {
  const taken = gaps.imports.map(({ to }) => to).filter(isTestFile);
  return (file) => isExcludedCode(file) && taken.some((test) => file === test || file.startsWith(`${path.posix.dirname(test)}/`));
}

function unreadOf(before: TreeFacts, after: TreeFacts, paths: readonly string[], shapes: readonly string[]): Unread {
  const changed = new Set(changedFiles(before, after));
  const isTaken = takenTests(after);
  const { fresh, known } = importGaps(before, after);
  // Of Go and C# nobody looks at what a file can do (`gaps.notSought`), so none of it was read whole.
  const files = [...paths.filter((file) => isUnreadCode(file) || isTaken(file) || isForeignFile(file) || (isProductFile(file) && !changed.has(file))), ...after.gaps.files.filter((file) => changed.has(file))];
  // Whoever uses a loader hands it what it loads: a gap of a file that did not change counts for those as well.
  const isNear = ({ file, computed }: ImportGap): boolean => changed.has(file) || (computed === true && [...changed].some((user) => own(after.edges, `${user}>${file}`) !== undefined));
  return { imports: fresh, known: known.filter(isNear), files: [...new Set(files)].sort(), names: [...new Set([...after.gaps.names, ...shapes])].sort() };
}

/**
 * What changed between two trees. The parts are named as the tree **before** the change names them, so a change cannot
 * redraw the borders it is measured by. Only a new file that nothing named before lies in the part the change gives it.
 */
export function compareTrees(before: TreeFacts, after: TreeFacts, { renames, paths }: GitChange): ComparedTrees {
  const now = new Map(renames);
  const [oldFiles, files] = [Object.keys(before.files), Object.keys(after.files)];
  const nowAt = (file: string): string => now.get(file) ?? file;
  const stayed = oldFiles.map(nowAt).filter((file) => own(after.files, file) !== undefined);
  const [old, later] = [new PartMap(before.documents.parts), PartMap.orNone(after.documents.parts)];
  const map = old.with(later, stayed);
  const partsFile = before.documents.parts !== after.documents.parts;
  const partsFollow = partsFile && later.follows(map, files);
  const part = (file: string): string => map.part(file);
  const region = (file: string): string => map.region(file);
  const oldParts = new Set(oldFiles.map(part));
  const partEdges = newEdges(before, after, { before: (file) => part(nowAt(file)), after: part, part });
  const crossed = new Set(partEdges.map((edge) => `${edge.from} > ${edge.to}`));
  const partOfRegion = new Map([...oldFiles.map(nowAt), ...files].map((file) => [region(file), part(file)]));
  const regionEdges = newEdges(before, after, { before: (file) => region(nowAt(file)), after: region, part }).filter((edge) => !crossed.has(`${partOfRegion.get(edge.from)} > ${partOfRegion.get(edge.to)}`));
  const { failed, ...declared } = new DeclarationDiff(before, after, map, nowAt).changes();
  const change: TreeChange = {
    newParts: without(files.map(part), oldParts),
    goneParts: without(oldFiles.map(part), new Set(files.map(part))),
    newRegions: without(files.map(region), new Set(oldFiles.map((file) => region(nowAt(file))))).map((name) => ({ part: partOfRegion.get(name) ?? name, region: name })),
    partEdges,
    regionEdges,
    ...declared,
    abilities: newAbilities(before, after, map, nowAt),
    packages: newPackages(before, after),
    packagesGone: gonePackages(before, after),
    formats: formatChanges(before.documents, after.documents, map),
    decisions: decisionChanges(before.documents, after.documents, nowAt),
    invariants: before.documents.invariants !== after.documents.invariants,
    cycles: Math.max(0, after.documents.cycles - before.documents.cycles),
    ruleFiles: [...new Set([...Object.keys(before.documents.ruleFiles), ...Object.keys(after.documents.ruleFiles)])].filter((file) => own(before.documents.ruleFiles, file) !== own(after.documents.ruleFiles, file)).sort(),
    partsFile,
    ...(partsFollow ? { partsFollow: true as const } : {}),
    levelsFile: null,
    files: changedFiles(before, after),
    unread: unreadOf(before, after, paths, failed),
  };
  const [called, renamed] = [newNames(map, later, files, oldParts), partsFollow ? otherNames(old, later, files) : []];
  return { change, places: placesOf(change, map), ...(Object.keys(called).length === 0 ? {} : { called }), ...(renamed.length === 0 ? {} : { renamed }) };
}

/**
 * What the project calls a part after the change, where all of its files, and no others, have one other name for it now. A
 * part that keeps its name and seems to lie in one of those stands among them, for a region is named in the same way.
 */
function newNames(map: PartMap, later: PartMap, files: readonly string[], oldParts: ReadonlySet<string>): Record<string, string> {
  const [names, holders] = [new Map<string, Set<string>>([...oldParts].map((part) => [part, new Set()])), new Map<string, Set<string>>()];
  for (const file of files) {
    const [part, name] = [map.part(file), later.nameOf(file) ?? ''];
    names.set(part, (names.get(part) ?? new Set()).add(name));
    holders.set(name, (holders.get(name) ?? new Set()).add(part));
  }
  const renamed = new Map([...names].flatMap(([part, [name = '', ...others]]) => (name === '' || name === part || others.length > 0 || holders.get(name)!.size > 1 ? [] : [[part, name] as const])));
  const seemsInside = [...names.keys()].filter((part) => !renamed.has(part) && [...renamed.keys()].some((one) => part.startsWith(`${one}/`)));
  return Object.fromEntries([...renamed, ...seemsInside.map((part) => [part, part] as const)]);
}

/** Every name of a part or a region that is another one now, for whoever kept the old one. */
function otherNames(old: PartMap, later: PartMap, files: readonly string[]): readonly (readonly [string, string])[] {
  const pairs = files.flatMap((file) => [[old.part(file), later.part(file)] as const, [old.region(file), later.region(file)] as const]).filter(([had, has]) => had !== has);
  return [...new Map(pairs.map((pair) => [pair.join('\n'), pair])).values()];
}

function placesOf(change: TreeChange, map: PartMap): Record<string, FilePlace> {
  const files = [...new Set([...change.files, ...[...change.shapes, ...change.added, ...change.gone, ...change.abilities].map(({ file }) => file)])].sort();
  return Object.fromEntries(files.map((file) => [file, { part: map.part(file), region: map.region(file), ...(map.isGuard(file) ? { guard: true as const } : {}), ...(map.isSdk(file) ? { sdk: true as const } : {}) }]));
}
