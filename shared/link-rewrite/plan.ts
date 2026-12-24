import { VaultLayout, dirOf, relativePath, samePath, travelTarget } from '../link-layout';
import { replaceLinks, scanLinks, type LinkRef, type LinkReplacement } from '../link-scan';
import { encodeLinkPath } from '../vault-link';
import { NOTE_FILE, fitsWikilink, wikilinkTargetFor } from '../wikilinks';

/**
 * Link integrity across a rename / move (milestone 59, ADR-0059). Pure:
 * given the vault's file list, the note contents and one `from -> to`
 * rename, it plans which links must change and which attachments travel
 * along. `rewriter.ts` feeds it and carries the plan out.
 *
 * The rule is "what did this reference open BEFORE, and does the unchanged
 * text still open that AFTER?", read as the editor reads it (`link-layout.ts`).
 * Only a reference whose answer changes is rewritten -- so a moved note
 * keeps `[[Note]]` while its name stays unique, and a rename rewrites
 * exactly the links the editor would have followed.
 *
 * Attachments (images, PDFs, any non-note file a note embeds or links):
 * when a note changes folder, a file referenced relative to that note and
 * by nothing outside the move travels WITH it, link text untouched. A file
 * other notes use too stays put and the moved note's reference is
 * rewritten instead. Across vaults there is nothing to rewrite to, so the
 * exclusive file moves and a shared one is copied.
 */

/** One note's rewritten content. `path` is the note's path BEFORE the rename. */
export interface LinkPatch {
  path: string;
  newPath: string;
  before: string;
  after: string;
  /** References rewritten in this note. */
  links: number;
  /** The exchanges that made `after`, to repeat them on another state of the text. */
  replacements: LinkReplacement[];
}

/** An attachment that travels with its note. Paths are vault-relative. */
export interface AssetMove {
  kind: 'move' | 'copy';
  from: string;
  to: string;
}

/** An attachment of a note moved to another vault, and the other file (`to`) the note finds there in its place. */
export interface AssetTaken {
  from: string;
  to: string;
}

export interface RenamePlan {
  patches: LinkPatch[];
  assets: AssetMove[];
  taken: AssetTaken[];
}

export interface RenamePlanInput {
  /** Every file in the source vault before the rename (vault-relative). */
  files: readonly string[];
  fromRel: string;
  toRel: string;
  /** Note contents by path before the rename, `\n` line endings; a note without an entry could not be read. */
  contents: ReadonlyMap<string, string>;
  /**
   * The TARGET vault's files for a cross-vault move; absent within one
   * vault. Wikilinks are vault-scoped, so a cross-vault plan carries no
   * patches -- only the attachments that follow the moved notes.
   */
  targetFiles?: readonly string[];
  /** Folders of the source vault that could not be read. What the notes in them use is not known. */
  unreadFolders?: readonly string[];
  /** The files git ignores (ADR-0116), before the rename. */
  ignored?: ReadonlySet<string>;
  /** The same in the target vault, when that is another one. */
  targetIgnored?: ReadonlySet<string>;
  /** Whether git will ignore a file at its new place. Absent: a moved file stays what it was. */
  ignoredAfter?: (path: string) => boolean;
  /** Attachments that must stay where they are, in lower case: the links to them are rewritten instead. */
  staying?: ReadonlySet<string>;
  /** The attachments an earlier plan of this rename decided on, taken as they are. */
  assets?: readonly AssetMove[];
  /** The references found so far, by note: a second plan over the same contents does not scan them again. */
  scanned?: Map<string, readonly LinkRef[]>;
}

/** One rename while it is planned. */
interface Move {
  readonly input: RenamePlanInput;
  readonly before: VaultLayout;
  readonly after: VaultLayout;
  readonly refs: ReadonlyMap<string, readonly LinkRef[]>;
  remap(path: string): string;
  isMoved(path: string): boolean;
}

function startMove(input: RenamePlanInput): Move {
  const { files, fromRel, toRel, contents, targetFiles, scanned } = input;
  const prefix = `${fromRel}/`;
  const isMoved = (path: string): boolean => path === fromRel || path.startsWith(prefix);
  const remap = (path: string): string => (isMoved(path) ? toRel + path.slice(fromRel.length) : path);
  const refs = new Map<string, readonly LinkRef[]>();
  for (const file of files) {
    const content = NOTE_FILE.test(file) ? contents.get(file) : undefined;
    if (content !== undefined) {
      const found = scanned?.get(file) ?? scanLinks(content);
      scanned?.set(file, found);
      refs.set(file, found);
    }
  }
  const after = targetFiles === undefined ? files.map(remap) : [...targetFiles, ...files.filter(isMoved).map(remap)];
  const isIgnored = (path: string): boolean => input.ignored?.has(path) === true;
  return { input, before: new VaultLayout(files, isIgnored), after: new VaultLayout(after, ignoredAfter(input, files.filter(isMoved), remap)), refs, remap, isMoved };
}

/** Whether git ignores a file once the rename is done. */
function ignoredAfter(input: RenamePlanInput, moved: readonly string[], remap: (path: string) => string): (path: string) => boolean {
  const { ignored = new Set<string>(), targetIgnored = ignored, ignoredAfter: test } = input;
  const origins = new Map(moved.map((path) => [remap(path), path]));
  const places = new Set(input.targetFiles ?? input.files);
  return (path) => {
    const origin = origins.get(path);
    if (origin === undefined && places.has(path)) {
      return targetIgnored.has(path);
    }
    return test?.(path) ?? (origin !== undefined && ignored.has(origin));
  };
}

/**
 * Whether nothing outside the move uses an attachment. A note that could
 * not be read may use it, and so may one in a folder that could not: then
 * the answer is no.
 */
function exclusiveTest(move: Move): (asset: string) => boolean {
  const { files, unreadFolders = [] } = move.input;
  if (unreadFolders.some((folder) => !move.isMoved(folder)) || files.some((file) => NOTE_FILE.test(file) && !move.isMoved(file) && !move.refs.has(file))) {
    return () => false;
  }
  const usedOutside = new Set<string>();
  for (const [note, refs] of move.refs) {
    if (!move.isMoved(note)) {
      for (const ref of refs) {
        usedOutside.add(move.before.resolve(ref, note)?.toLowerCase() ?? '');
      }
    }
  }
  return (asset) => !usedOutside.has(asset.toLowerCase());
}

/** The non-note files the moved notes refer to, with the reference. */
function* attachmentsOf(move: Move): Generator<{ note: string; ref: LinkRef; asset: string }> {
  for (const [note, refs] of move.refs) {
    for (const ref of move.isMoved(note) ? refs : []) {
      const asset = move.before.resolve(ref, note);
      if (asset !== null && !NOTE_FILE.test(asset)) {
        yield { note, ref, asset };
      }
    }
  }
}

/** The moved notes that refer to `asset`, by their new paths. */
export function movedNotesWith(input: RenamePlanInput, asset: string): string[] {
  const move = startMove(input);
  return [...new Set([...attachmentsOf(move)].filter((use) => samePath(use.asset, asset)).map((use) => move.remap(use.note)))];
}

/** Decides which attachments travel. */
function planAssets(move: Move): AssetMove[] {
  const crossVault = move.input.targetFiles !== undefined;
  const exclusive = exclusiveTest(move);
  const assets = new Map<string, AssetMove>();
  for (const { note, ref, asset } of attachmentsOf(move)) {
    if (move.isMoved(asset) || assets.has(asset.toLowerCase()) || move.input.staying?.has(asset.toLowerCase()) === true) {
      continue;
    }
    const kind = exclusive(asset) ? 'move' : 'copy';
    const beside = travelTarget(note, move.remap(note), ref, asset);
    // A reference from the top of the vault keeps its path in the other vault.
    const to = crossVault ? (beside ?? asset) : kind === 'move' ? beside : null;
    if (to === null || (!crossVault && samePath(to, asset)) || move.after.has(to)) {
      continue;
    }
    const travels: AssetMove = { kind, from: asset, to };
    assets.set(asset.toLowerCase(), travels);
    place(move, travels);
  }
  return [...assets.values()];
}

/** Puts a travelling attachment into the layout after the move. */
function place(move: Move, asset: AssetMove): void {
  if (move.input.targetFiles === undefined) {
    move.after.delete(asset.from);
  }
  move.after.add(asset.to);
}

/** In the other vault: the attachments in whose place a moved note finds a file that is not its own. */
function takenPlaces(move: Move, assets: readonly AssetMove[]): AssetTaken[] {
  const travelled = new Map(assets.map((asset) => [asset.from, asset.to]));
  const taken = new Map<string, AssetTaken>();
  for (const { note, ref, asset } of attachmentsOf(move)) {
    const own = travelled.get(asset) ?? (move.isMoved(asset) ? move.remap(asset) : null);
    const found = move.after.resolve(ref, move.remap(note));
    if (found !== null && !samePath(found, own)) {
      taken.set(asset, { from: asset, to: found });
    }
  }
  return [...taken.values()];
}

/** The exchange that makes `ref` in the note `note` open `want`. */
function replacementFor(ref: LinkRef, note: string, want: string, after: VaultLayout): LinkReplacement {
  const { kind, bracketed, target } = ref;
  const made = { kind, bracketed, target };
  const relative = relativePath(dirOf(note), want);
  if (kind === 'html') {
    return { ...made, text: relative };
  }
  if (kind === 'embed') {
    return { ...made, text: encodeLinkPath(relative, bracketed) };
  }
  if (kind === 'link') {
    const short = /\.md$/i.test(target) ? null : encodeLinkPath(relative.replace(/\.md$/i, ''), bracketed);
    const keeps = short !== null && samePath(after.link(short, note), want);
    return { ...made, text: keeps ? short : encodeLinkPath(relative, bracketed) };
  }
  const text = wikiText(ref, note, want, after);
  if (text !== null) {
    return { ...made, text };
  }
  const label = want.slice(want.lastIndexOf('/') + 1).replace(NOTE_FILE, '');
  return { ...made, text: encodeLinkPath(relative, false), label };
}

/**
 * The target that makes a wiki link open `want`, in the style of the one it
 * replaces: a bare name stays one while it resolves, an extension stays.
 */
function wikiText(ref: LinkRef, note: string, want: string, after: VaultLayout): string | null {
  const byName = !ref.target.includes('/');
  if (NOTE_FILE.test(want) && !NOTE_FILE.test(ref.target)) {
    return wikilinkTargetFor(want, byName, (target) => after.wikilink(target, note));
  }
  const name = want.slice(want.lastIndexOf('/') + 1);
  // An embedded picture keeps its path: other programs look for a bare name elsewhere.
  const forms = byName && (ref.kind === 'wikilink' || NOTE_FILE.test(want)) ? [name, want] : [want];
  const opens = (target: string): boolean => after.resolve({ ...ref, target }, note) === want;
  return forms.find((target) => fitsWikilink(target) && opens(target)) ?? null;
}

function planPatches(move: Move, assets: readonly AssetMove[]): LinkPatch[] {
  const travelled = new Map(assets.map((asset) => [asset.from, asset.to]));
  const patches: LinkPatch[] = [];
  for (const [path, refs] of move.refs) {
    const newPath = move.remap(path);
    const replacements: LinkReplacement[] = [];
    for (const ref of refs) {
      const opened = move.before.resolve(ref, path);
      if (opened === null) {
        continue;
      }
      const want = travelled.get(opened) ?? move.remap(opened);
      if (!samePath(move.after.resolve(ref, newPath), want)) {
        const made = replacementFor(ref, newPath, want, move.after);
        replacements.push({ ...made, text: made.text + move.before.fragmentOf(ref, path) });
      }
    }
    const before = move.input.contents.get(path) ?? '';
    const { content: after, links } = replaceLinks(before, replacements);
    if (after !== before) {
      patches.push({ path, newPath, before, after, links, replacements });
    }
  }
  return patches.sort((a, b) => a.newPath.localeCompare(b.newPath));
}

/** Plans the link rewrites and attachment moves for one rename / move. */
export function planRename(input: RenamePlanInput): RenamePlan {
  const move = startMove(input);
  input.assets?.forEach((asset) => place(move, asset));
  const assets = [...(input.assets ?? planAssets(move))];
  return input.targetFiles === undefined
    ? { patches: planPatches(move, assets), assets, taken: [] }
    : { patches: [], assets, taken: takenPlaces(move, assets) };
}
