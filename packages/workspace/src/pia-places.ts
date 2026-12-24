/**
 * The access lists by place (ADR-0141): a rule is written under the source a folder lies in, but what it marks is a
 * folder on disk. This file reads a rule as that folder and writes it back under the source it lies in now, so a mark
 * stays on its folder when the folder is renamed or moved, or becomes a source of its own, and holds whichever source
 * the folder is read through. Paths are absolute, compared without regard to case; where a link leads, the caller has
 * resolved (`PlacedSource.real`, `inner`), so a folder reached under two names is one folder.
 */
import { PIA_ACCESS_DEFAULT, compactPiaAccess, piaAccessOf, piaFolderRules, piaSourceRule, type PiaAccess, type PiaAccessState } from './pia-access';

/** A source of the workspace by its key in `pia:` and its folder on this device. */
export interface PlacedSource {
  readonly key: string;
  readonly path: string;
  /** Where `path` really lies, when that is another spelling. */
  readonly real?: string;
  /** By a rule's folder in this source (lower case): where that folder really lies, when a link inside the source leads elsewhere. */
  readonly inner?: Readonly<Record<string, string>>;
}

/** One rule and the folder it marks, relative to the folder that was asked about ('' = that folder itself). */
export interface PlacedMark {
  readonly list: 'sources' | 'folders';
  readonly key: string;
  readonly rel: string;
  readonly state: PiaAccessState;
}

/** One rule set (`now`) where `was` stood before; undefined = no rule. */
export interface MarkChange {
  readonly list: 'sources' | 'folders';
  readonly key: string;
  readonly was: PiaAccessState | undefined;
  readonly now: PiaAccessState | undefined;
}

const segments = (path: string): string[] => path.replace(/\\/g, '/').split('/').filter((part) => part !== '' && part !== '.');

/** `inner` relative to `outer` (`/`-separated, '' = the same folder); null when it does not lie in it. */
export function relativeInside(outer: string, inner: string): string | null {
  const [a, b] = [segments(outer), segments(inner)];
  return a.length <= b.length && a.every((part, i) => part.toLowerCase() === b[i]!.toLowerCase()) ? b.slice(a.length).join('/') : null;
}

/** Every name of a source: its path, and where that really lies. */
export const placesOf = (source: PlacedSource): readonly string[] => (source.real === undefined ? [source.path] : [source.path, source.real]);

/** The folder of `source` relative to the folder at `paths` (its several names); null when it does not lie there. */
export const sourceInside = (source: PlacedSource, paths: readonly string[]): string | null => withinAny(paths, placesOf(source));

/** {@link relativeInside} over every name of both folders: a folder with two names inside the other lies in two places there. */
export const withinAll = (outers: readonly string[], inners: readonly string[]): readonly string[] =>
  [...new Set(outers.flatMap((outer) => inners.flatMap((inner) => relativeInside(outer, inner) ?? [])))];

/** The first of those places. */
const withinAny = (outers: readonly string[], inners: readonly string[]): string | null => withinAll(outers, inners)[0] ?? null;

const joined = (...parts: readonly string[]): string => parts.filter((part) => part !== '').join('/');

const isClosing = (state: PiaAccessState | undefined): state is PiaAccessState => state === 'none' || state === 'local';
const RANK: Readonly<Record<PiaAccessState, number>> = { open: 0, ask: 0, local: 1, none: 2 };

/** The stricter of two states (*Deny*, then *Private*, then the rest); `a` where they are equally strict. */
export function strictestPia(a: PiaAccessState, b: PiaAccessState | undefined): PiaAccessState {
  return b !== undefined && RANK[b] > RANK[a] ? b : a;
}

/** The source a folder lies in, the nearest one (the first of two on the same folder), and the folder inside it. */
export function placeOf(sources: readonly PlacedSource[], path: string): { readonly source: PlacedSource; readonly folder: string } | null {
  let found: { source: PlacedSource; folder: string } | null = null;
  for (const source of sources) {
    const folder = withinAny(placesOf(source), [path]);
    if (folder !== null && (found === null || segments(folder).length < segments(found.folder).length)) {
      found = { source, folder };
    }
  }
  return found;
}

/** Every rule on the folder at `at` (one path, or its several names) or a folder below it, wherever its source lies, each at its first place. */
export function marksUnder(pia: PiaAccess, sources: readonly PlacedSource[], at: string | readonly string[]): PlacedMark[] {
  return placesUnder(pia, sources, typeof at === 'string' ? [at] : at).flatMap(({ rels, ...mark }) => (rels[0] === undefined ? [] : [{ ...mark, rel: rels[0] }]));
}

/** The same with every place: what a reader meets, by whichever name he comes. */
export const everyMarkUnder = (pia: PiaAccess, sources: readonly PlacedSource[], at: readonly string[]): PlacedMark[] =>
  placesUnder(pia, sources, at).flatMap(({ rels, ...mark }) => rels.map((rel) => ({ ...mark, rel })));

function placesUnder(pia: PiaAccess, sources: readonly PlacedSource[], paths: readonly string[]): (Omit<PlacedMark, 'rel'> & { readonly rels: readonly string[] })[] {
  return sources.flatMap((source) => {
    const rule = piaSourceRule(pia, source.key);
    const own = piaFolderRules(pia).filter((folder) => folder.source.toLowerCase() === source.key.toLowerCase());
    return [
      ...(rule === undefined ? [] : [{ list: 'sources' as const, key: rule.key, rels: withinAll(paths, placesOf(source)), state: rule.state }]),
      ...own.map((folder) => {
        const elsewhere = source.inner?.[folder.folder.toLowerCase()];
        const places = [...placesOf(source).map((place) => joined(place, folder.folder)), ...(elsewhere === undefined ? [] : [elsewhere])];
        return { list: 'folders' as const, key: folder.key, rels: withinAll(paths, places), state: folder.state };
      }),
    ];
  });
}

/** The rule on exactly this list and key, whatever its case. */
function ruleAt(pia: PiaAccess, list: 'sources' | 'folders', key: string): PiaAccessState | undefined {
  return Object.entries(pia[list] ?? {}).find(([name]) => name.toLowerCase() === key.toLowerCase())?.[1];
}

/** What sets `state` on the folder `path`; nothing when it lies in no source. A stricter rule that stands there stays. */
function markAt(pia: PiaAccess, sources: readonly PlacedSource[], path: string, state: PiaAccessState): MarkChange[] {
  const place = placeOf(sources, path);
  if (place === null) {
    return [];
  }
  const list = place.folder === '' ? 'sources' : 'folders';
  const key = joined(place.source.key, place.folder);
  const was = ruleAt(pia, list, key);
  return [{ list, key, was, now: strictestPia(state, was) }];
}

/** What comes with a folder: the rules on it and below, and the state it was closed by where none of them says it. */
export interface Arriving {
  readonly marks: readonly PlacedMark[];
  readonly around?: PiaAccessState;
}

/** What closes the folder `path` as a whole, by a rule on it or above it, through whichever source; undefined when nothing does. */
export function closedAround(pia: PiaAccess, sources: readonly PlacedSource[], path: string): PiaAccessState | undefined {
  const place = placeOf(sources, path);
  const state = place === null ? undefined : piaAccessOf(piaThrough(pia, sources, place.source), place.source.key, place.folder);
  return isClosing(state) ? state : undefined;
}

/**
 * The rules that put what is `arriving` onto the folder `to` and below it. A rule left there from before that is looser than what
 * arrives is raised to it: what was closed never opens by the name it gets.
 */
export function marksOnto(pia: PiaAccess, sources: readonly PlacedSource[], arriving: Arriving, to: string): MarkChange[] {
  const strictest = new Map<string, PlacedMark>();
  for (const mark of arriving.marks) {
    const own = strictest.get(mark.rel.toLowerCase());
    strictest.set(mark.rel.toLowerCase(), own === undefined ? mark : { ...own, state: strictestPia(own.state, mark.state) });
  }
  const lists: PiaAccess = {
    default: strictest.get('')?.state ?? arriving.around ?? PIA_ACCESS_DEFAULT,
    folders: Object.fromEntries([...strictest.values()].filter((mark) => mark.rel !== '').map((mark) => [`at/${mark.rel}`, mark.state])),
  };
  const raised = marksUnder(pia, sources, to)
    .filter((mark) => !strictest.has(mark.rel.toLowerCase()))
    .map((mark): MarkChange => ({ list: mark.list, key: mark.key, was: mark.state, now: strictestPia(mark.state, piaAccessOf(lists, 'at', mark.rel)) }))
    .filter((change) => change.now !== change.was);
  return [...raised, ...[...strictest.values()].flatMap((mark) => markAt(pia, sources, joinedPath(to, mark.rel), mark.state))];
}

const joinedPath = (base: string, rel: string): string => (rel === '' ? base : `${base.replace(/[\\/]+$/, '')}/${rel}`);

/**
 * `pia` with the changes made (`now`) or taken back (`was`). A rule that no longer reads as the change left it was
 * changed since by the owner and stays.
 */
export function applyMarkChanges(pia: PiaAccess, changes: readonly MarkChange[], to: 'now' | 'was' = 'now'): PiaAccess {
  const lists = { sources: { ...pia.sources }, folders: { ...pia.folders } };
  for (const change of changes) {
    const rules = lists[change.list];
    const standing = Object.keys(rules).find((name) => name.toLowerCase() === change.key.toLowerCase());
    if ((standing === undefined ? undefined : rules[standing]) !== (to === 'now' ? change.was : change.now)) {
      continue;
    }
    if (standing !== undefined) {
      delete rules[standing];
    }
    const state = change[to];
    if (state !== undefined) {
      rules[change.key] = state;
    }
  }
  return compactPiaAccess({ default: pia.default, sources: lists.sources, folders: lists.folders });
}

/** What drops `marks`, but for the ones a change of `kept` wrote again under the same key. */
export function marksOff(marks: readonly PlacedMark[], kept: readonly MarkChange[]): MarkChange[] {
  const again = new Set(kept.map((change) => `${change.list}:${change.key.toLowerCase()}`));
  return marks.filter((mark) => !again.has(`${mark.list}:${mark.key.toLowerCase()}`)).map((mark) => ({ list: mark.list, key: mark.key, was: mark.state, now: undefined }));
}

/** The lists once `added` is a source of its own: the marks on its folder and below stand under it, and what its folder was closed by. */
export function piaWithSource(pia: PiaAccess, before: readonly PlacedSource[], added: PlacedSource): PiaAccess {
  const place = placeOf(before, added.path);
  if (place === null || relativeInside(added.path, place.source.path) === '') {
    return pia;
  }
  const around = piaAccessOf(pia, place.source.key, place.folder);
  const marks = marksUnder(pia, before, added.path).filter((mark) => mark.list === 'folders' && mark.key.toLowerCase().startsWith(`${place.source.key.toLowerCase()}/`));
  const own: PlacedMark[] = isClosing(around) && !marks.some((mark) => mark.rel === '') ? [{ list: 'sources', key: added.key, rel: '', state: around }] : [];
  const changes = marksOnto(pia, [...before, added], { marks: [...own, ...marks] }, added.path);
  return applyMarkChanges(applyMarkChanges(pia, changes), marksOff(marks, changes));
}

/** What puts the marks of the source `gone` onto the source its folder lies in; none when it lies in none of `after`. */
export function marksOfSource(pia: PiaAccess, after: readonly PlacedSource[], gone: PlacedSource): { readonly on: readonly MarkChange[]; readonly off: readonly MarkChange[] } {
  if (placeOf(after, gone.path) === null) {
    return { on: [], off: [] };
  }
  const marks = marksUnder(pia, [gone], gone.path);
  const whole: PlacedMark[] = !marks.some((mark) => mark.rel === '') && isClosing(pia.default) ? [{ list: 'sources', key: gone.key, rel: '', state: pia.default }] : [];
  const on = marksOnto(pia, after, { marks: [...whole, ...marks] }, gone.path);
  return { on, off: marksOff(marks, on) };
}

/** The lists once the source `gone` is none any more; its rules stay as they are where its folder lies in no other source. */
export function piaWithoutSource(pia: PiaAccess, after: readonly PlacedSource[], gone: PlacedSource): PiaAccess {
  const { on, off } = marksOfSource(pia, after, gone);
  return applyMarkChanges(applyMarkChanges(pia, on), off);
}

/**
 * The lists as a reader of the source `through` meets them. A folder of the workspace can be reached through two
 * sources, one inside the other, or by two names inside one, where a link leads to it; what closes it under one name
 * closes it under every other. Only a closing rule is taken over, never one that opens, and the rule on the outer source
 * as a whole is not (a source without a rule of its own takes the default).
 */
export function piaThrough(pia: PiaAccess, sources: readonly PlacedSource[], through: PlacedSource): PiaAccess {
  const changes: MarkChange[] = [];
  const tighten = (rel: string, state: PiaAccessState | undefined): void => {
    if (isClosing(state)) {
      const list = rel === '' ? 'sources' : 'folders';
      const key = joined(through.key, rel);
      const was = ruleAt(applyMarkChanges(pia, changes), list, key);
      const now = strictestPia(state, was);
      changes.push(...(now === was ? [] : [{ list, key, was, now } as const]));
    }
  };
  for (const other of sources.filter((source) => source.key.toLowerCase() !== through.key.toLowerCase())) {
    const outside = withinAll(placesOf(other), placesOf(through));
    for (const folder of outside.filter((place) => place !== '')) {
      const exact = ruleAt(pia, 'folders', joined(other.key, folder));
      const above = piaAccessOf({ default: 'open', ...(pia.folders === undefined ? {} : { folders: pia.folders }) }, other.key, folder);
      tighten('', exact ?? (piaSourceRule(pia, through.key) === undefined ? above : undefined));
    }
    everyMarkUnder(pia, [other], placesOf(through))
      .filter((mark) => mark.rel !== '' || outside.includes(''))
      .forEach((mark) => tighten(mark.rel, mark.state));
  }
  everyMarkUnder(pia, [through], placesOf(through))
    .filter((mark) => mark.list === 'folders')
    .forEach((mark) => tighten(mark.rel, mark.state));
  return changes.length === 0 ? pia : applyMarkChanges(pia, changes);
}
