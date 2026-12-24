import * as fs from 'node:fs';
import * as path from 'node:path';
import { PIA_ACCESS_INITIAL, PIA_MAIN_SOURCE, foreignKeysOf, isPiaAccessInitial, marksOf, piaFolderRules, relativeInside, type PiaAccess, type PiaAccessState, type PlacedSource, type WorkspaceDefinition } from '../../packages/workspace/src/index';
import { applyMarkChanges, closedAround, marksOnto, marksUnder, placeOf, strictestPia } from '../../packages/workspace/src/pia-places';
import type { WorkspaceView } from '../../shared/ipc/workspace';

/** The access lists of a workspace beside its files on this device: where its sources lie, and what changed or is gone. */

/** Every folder a rule names, of the access lists and of the marks for text from others: where each lies is asked of the disk. */
export function rulesOf({ pia, foreign }: Pick<WorkspaceDefinition, 'pia' | 'foreign'>): PiaAccess {
  return { ...(pia ?? PIA_ACCESS_INITIAL), folders: { ...marksOf(foreign).folders, ...pia?.folders } };
}

/** The sources by their key in `pia:` and their folder here. */
export function placedOf(view: WorkspaceView): PlacedSource[] {
  return view.sources.map((source) => {
    const key = source.kind === 'main' ? PIA_MAIN_SOURCE : source.name;
    // A folder that is not there lies where it was seen last.
    const seen = { ...(source.real === undefined ? {} : { real: source.real }), ...(source.inner === undefined ? {} : { inner: source.inner }) };
    return { key, path: source.path, ...(fs.existsSync(source.path) ? realPlaces(key, source.path, rulesOf(view)) : seen) };
  });
}

/** `folder` with every link on the way followed, also where it does not exist (yet): its nearest existing folder decides. */
function followed(folder: string): string {
  const rest: string[] = [];
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch {
      if (path.dirname(at) === at) {
        return path.resolve(folder);
      }
      rest.unshift(path.basename(at));
    }
  }
}

/** The names of the folder at `folder`: as written, and with the links on the way to it followed (not itself, should it be one). */
export function namesOf(folder: string): readonly string[] {
  const own = path.resolve(folder);
  const real = path.join(followed(path.dirname(own)), path.basename(own));
  return relativeInside(folder, real) === '' ? [folder] : [folder, real];
}

/** Where a source, and the folders of the rules in it, really lie; nothing where the written path says it. */
export function realPlaces(key: string, folder: string, pia: PiaAccess | undefined): Pick<PlacedSource, 'real' | 'inner'> {
  const real = followed(folder);
  const inner = piaFolderRules(pia ?? PIA_ACCESS_INITIAL)
    .filter((rule) => rule.source.toLowerCase() === key.toLowerCase())
    .map((rule) => [rule.folder, followed(path.join(folder, rule.folder))] as const)
    .filter(([inside, at]) => relativeInside(path.join(real, inside), at) !== '')
    .map(([inside, at]) => [inside.toLowerCase(), at] as const);
  return { ...(relativeInside(folder, real) === '' ? {} : { real }), ...(inner.length === 0 ? {} : { inner: Object.fromEntries(inner) }) };
}

/** Whether a folder stands at `place` under any spelling of its case, as a neighbour can where the disk tells them apart. */
export function folderStands(place: string): boolean {
  const { root } = path.parse(path.resolve(place));
  let found = [root];
  for (const name of path.resolve(place).slice(root.length).split(/[\\/]/).filter((part) => part !== '')) {
    found = found.flatMap((folder) => entriesOf(folder, name).filter((entry) => entry.toLowerCase() === name.toLowerCase()).map((entry) => path.join(folder, entry)));
  }
  return found.some((folder) => fs.lstatSync(folder, { throwIfNoEntry: false })?.isFile() !== true);
}

/** The names in a folder; the one asked for when it cannot be listed for another reason than being gone. */
function entriesOf(folder: string, name: string): string[] {
  try {
    return fs.readdirSync(folder);
  } catch (error) {
    return ['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException).code)) ? [] : [name];
  }
}

/** `pia:` of a definition after its marks moved; nothing when they stay as they are. */
export function listsNow(def: WorkspaceDefinition, pia: PiaAccess): Partial<WorkspaceDefinition> {
  return pia === (def.pia ?? PIA_ACCESS_INITIAL) ? {} : { pia: isPiaAccessInitial(pia) ? undefined : pia };
}

/** The same for `foreign:`. */
export function foreignNow(def: WorkspaceDefinition, marks: PiaAccess): Partial<WorkspaceDefinition> {
  const keys = foreignKeysOf(marks);
  return JSON.stringify(keys) === JSON.stringify(def.foreign ?? []) ? {} : { foreign: keys.length === 0 ? undefined : keys };
}

/** Both kinds of marks of a definition after one and the same change of place. */
export const placedNow = (def: WorkspaceDefinition, change: (rules: PiaAccess) => PiaAccess): Partial<WorkspaceDefinition> => ({
  ...listsNow(def, change(def.pia ?? PIA_ACCESS_INITIAL)),
  ...foreignNow(def, change(marksOf(def.foreign))),
});

const isClosing = (state: PiaAccessState): boolean => state === 'none' || state === 'local';

/** What `own` closes at `place`, its default where the folder lies in none of its sources. */
function closedBy(own: PiaAccess, sources: readonly PlacedSource[], place: string): PiaAccessState | undefined {
  const around = placeOf(sources, place) === null ? own.default : closedAround(own, sources, place);
  return around !== undefined && isClosing(around) ? around : undefined;
}

/** `pia` with each rule on a folder `other` closes at least as strict as that. */
function tightened(pia: PiaAccess, places: readonly PlacedSource[], other: { readonly pia: PiaAccess; readonly places: readonly PlacedSource[] }): PiaAccess {
  const changes = places.flatMap((source) =>
    marksUnder(pia, [source], source.path).map((mark) => ({ list: mark.list, key: mark.key, was: mark.state, now: strictestPia(mark.state, closedBy(other.pia, other.places, path.join(source.path, mark.rel))) })),
  );
  return applyMarkChanges(pia, changes.filter((change) => change.now !== change.was));
}

/** `shared` with the lists of `mine`, each mark on its folder: `from` and `to` are the sources of the two. The stricter one wins, and `shared` itself where nothing is added. */
export function withListsOf(shared: WorkspaceDefinition, mine: WorkspaceDefinition, places: { readonly from: readonly PlacedSource[]; readonly to: readonly PlacedSource[] }): WorkspaceDefinition {
  const theirs = shared.pia ?? PIA_ACCESS_INITIAL;
  const pia = joined(theirs, mine.pia ?? PIA_ACCESS_INITIAL, places);
  const foreign = foreignNow(shared, joined(marksOf(shared.foreign), marksOf(mine.foreign), places));
  const deny = [...new Set([...(shared.deny ?? []), ...(mine.deny ?? [])])];
  const same = JSON.stringify(pia) === JSON.stringify(theirs) && deny.length === (shared.deny ?? []).length && foreign.foreign === undefined;
  return same ? shared : { ...shared, ...(isPiaAccessInitial(pia) ? {} : { pia }), ...(deny.length === 0 ? {} : { deny }), ...foreign };
}

/** The rules `theirs` with those of `own`, by the folder each marks. */
function joined(theirs: PiaAccess, own: PiaAccess, places: { readonly from: readonly PlacedSource[]; readonly to: readonly PlacedSource[] }): PiaAccess {
  // No rule of one side opens what the other one closes.
  let pia: PiaAccess = { ...tightened(theirs, places.to, { pia: own, places: places.from }), default: strictestPia(theirs.default, own.default) };
  const kept = tightened(own, places.from, { pia: theirs, places: places.to });
  for (const source of places.from) {
    const arriving = marksUnder(kept, [source], source.path);
    const changes = marksOnto(pia, places.to, { marks: arriving }, source.path);
    // A folder that is in no source of the shared workspace keeps its rule under its old name.
    const homeless = placeOf(places.to, source.path) === null ? arriving.map((mark) => ({ list: mark.list, key: mark.key, was: undefined, now: mark.state })) : [];
    pia = applyMarkChanges(pia, [...changes, ...homeless]);
  }
  return pia;
}

/** The folder rules whose folder is not where the rule says, or whose source the workspace no longer has. */
export function missingMarks(view: WorkspaceView, rules: PiaAccess = view.pia ?? PIA_ACCESS_INITIAL): readonly string[] {
  const sources = placedOf(view);
  return piaFolderRules(rules)
    .filter((rule) => {
      const at = sources.findIndex((source) => source.key.toLowerCase() === rule.source.toLowerCase());
      return at < 0 || (view.sources[at]!.exists && !fs.existsSync(path.join(sources[at]!.path, rule.folder)));
    })
    .map((rule) => rule.key);
}

/** A definition file as it stands on disk; another text in it gives another stamp. */
export function definitionStamp(file: string): string {
  try {
    const { mtimeMs, ctimeMs, size, ino } = fs.statSync(file);
    return [mtimeMs, ctimeMs, size, ino].join(' ');
  } catch (error) {
    return String((error as NodeJS.ErrnoException).code);
  }
}
