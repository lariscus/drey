/**
 * The `[[wikilink]]` grammar and Obsidian-style resolution (ADR-0046), in
 * `shared/` since milestone 59 so the renderer (`WikilinkService`, the
 * editor decorations) and the main process (the rename link rewrite,
 * `shared/link-rewrite/plan.ts`) and the backlinks plugin agree on ONE
 * definition of what a link is and which note it opens.
 */

export interface WikilinkOccurrence {
  /** Position of the opening `[` within the scanned text. */
  index: number;
  /** Length of the whole `[[...]]` span. */
  length: number;
  /** Target (path or note name), trimmed; `''` for a same-file `[[#heading]]`. */
  target: string;
  /** `#heading` anchor, trimmed, without the `#`. */
  anchor: string | null;
  /** Display alias after `|`, trimmed. */
  alias: string | null;
  /** End of `target[#anchor]`, relative to `index` -- a `|` or the `]]` follows. */
  contentEnd: number;
  /** Start of the alias text, relative to `index` (only when `alias`). */
  aliasStart: number;
  /** Length of the RAW (untrimmed) target text, which starts at `index + 2`. */
  rawTargetLength: number;
}

const WIKILINK = /\[\[([^\[\]#|\n]*)(?:#([^\[\]|\n]+))?(?:\|([^\[\]\n]+))?\]\]/g;

/**
 * Every wikilink in `text`. Brackets inside the target are rejected by the
 * character classes (no nested `[`/`]`); `#` ends the target and starts the
 * anchor; `|` ends target/anchor and starts the alias. Occurrences with an
 * empty target *and* no anchor (`[[]]`, `[[|x]]`) are skipped.
 */
export function extractWikilinks(text: string): WikilinkOccurrence[] {
  const out: WikilinkOccurrence[] = [];
  for (const match of text.matchAll(WIKILINK)) {
    const target = (match[1] ?? '').trim();
    const anchor = match[2] !== undefined ? match[2].trim() : null;
    const alias = match[3] !== undefined ? match[3].trim() : null;
    if (target === '' && anchor === null) {
      continue;
    }
    const index = match.index;
    // match[0] is `[[<raw target>][#<raw anchor>][|<raw alias>]]`; the raw
    // (untrimmed) target spans to the first `#` / `|` / `]]`.
    const rawTargetEnd = 2 + match[1].length;
    const contentEnd = anchor !== null ? rawTargetEnd + 1 + match[2].length : rawTargetEnd;
    out.push({
      index,
      length: match[0].length,
      target,
      anchor,
      alias,
      contentEnd,
      aliasStart: contentEnd + 1,
      rawTargetLength: match[1].length,
    });
  }
  return out;
}

/** The files a wikilink can resolve to -- what the editor treats as a note. */
export const NOTE_FILE = /\.(md|markdown|mdx)$/i;

export interface NoteIndex {
  /** lowercase full path -> real path */
  byPath: Map<string, string>;
  /** lowercase basename (no extension) -> real paths */
  byName: Map<string, string[]>;
  /** real paths, sorted */
  all: string[];
  /** The files that are no notes; absent where only notes are known (backlinks). */
  files?: FileIndex;
  /** The same without what git ignores (ADR-0116), which a link finds first; absent when it ignores nothing here. */
  kept?: NoteIndex;
}

/** Files by lowercase path and by lowercase name, the extension included. */
export interface FileIndex {
  byPath: Map<string, string>;
  byName: Map<string, string[]>;
}

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function buildFileIndex(paths: readonly string[]): FileIndex {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const path of [...paths].sort((a, b) => a.localeCompare(b))) {
    byPath.set(path.toLowerCase(), path);
    const name = fileNameOf(path).toLowerCase();
    const list = byName.get(name);
    if (list) {
      list.push(path);
    } else {
      byName.set(name, [path]);
    }
  }
  return { byPath, byName };
}

/** The index of a vault's notes, and of its other files when they are given. `isIgnored`: whether git ignores one. */
export function buildNoteIndex(paths: readonly string[], files?: readonly string[], isIgnored?: (path: string) => boolean): NoteIndex {
  const index = indexOf(paths, files);
  if (isIgnored === undefined || ![...paths, ...(files ?? [])].some(isIgnored)) {
    return index;
  }
  const isKept = (path: string): boolean => !isIgnored(path);
  return { ...index, kept: indexOf(paths.filter(isKept), files?.filter(isKept)) };
}

function indexOf(paths: readonly string[], files: readonly string[] | undefined): NoteIndex {
  const sorted = [...paths].sort((a, b) => a.localeCompare(b));
  const byPath = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const path of sorted) {
    byPath.set(path.toLowerCase(), path);
    const base = fileNameOf(path).replace(/\.[^.]+$/, '').toLowerCase();
    const list = byName.get(base);
    if (list) {
      list.push(path);
    } else {
      byName.set(base, [path]);
    }
  }
  return { byPath, byName, all: sorted, ...(files === undefined ? {} : { files: buildFileIndex(files) }) };
}

function parentDir(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

/** The one of several files with the same name: a sibling of the linking note, else the shortest path. */
function nearest(hits: readonly string[] | undefined, fromPath: string | null): string | null {
  if (hits === undefined || hits.length === 0) {
    return null;
  }
  const fromDir = fromPath !== null ? parentDir(fromPath) : '';
  const sibling = hits.length === 1 ? undefined : hits.find((p) => parentDir(p) === fromDir);
  return sibling ?? [...hits].sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
}

/**
 * Resolves a link target to a note's vault-relative path, or null when
 * unknown. The exact path wins. A target with a `/` is a path otherwise
 * too, `.md` appended. Anything else is a note's name, a dot in it
 * included (`Release 1.2`), or its file name (`Plan.md`): unique names win
 * outright, ambiguous ones prefer a sibling in the linking note's own
 * folder, then the shortest path, then a plain locale compare so the pick
 * is deterministic. An empty target (`[[#heading]]`) is the linking note.
 */
export function resolveNoteTarget(
  rawTarget: string,
  fromPath: string | null,
  index: NoteIndex,
): string | null {
  const target = rawTarget.trim();
  if (target === '') {
    return fromPath;
  }
  const key = target.toLowerCase();
  const exact = index.byPath.get(key);
  if (exact !== undefined) {
    return exact;
  }
  if (target.includes('/')) {
    return index.byPath.get(`${key}.md`) ?? null;
  }
  const byFileName = NOTE_FILE.test(key)
    ? index.byName.get(key.replace(NOTE_FILE, ''))?.filter((path) => fileNameOf(path).toLowerCase() === key)
    : undefined;
  return nearest(byFileName, fromPath) ?? nearest(index.byName.get(key), fromPath);
}

/** The file that is no note behind a target (`paper.pdf`): by its path, then by its name. */
function resolveFileTarget(rawTarget: string, fromPath: string | null, files: FileIndex): string | null {
  const key = rawTarget.trim().toLowerCase();
  return files.byPath.get(key) ?? nearest(files.byName.get(key), fromPath);
}

/**
 * What a wiki link opens in one vault: the note of that name, else another file of that name. What git ignores comes
 * after everything else, so a built copy of a note never takes a link away from it. The editor, the `[[` completion
 * and the rename (`link-layout.ts`) all ask here.
 */
export function resolveLinkTarget(rawTarget: string, fromPath: string | null, index: NoteIndex): string | null {
  const kept = index.kept === undefined ? null : resolveIn(rawTarget, fromPath, index.kept);
  return kept ?? resolveIn(rawTarget, fromPath, index);
}

function resolveIn(rawTarget: string, fromPath: string | null, index: NoteIndex): string | null {
  const note = resolveNoteTarget(rawTarget, fromPath, index);
  return note !== null || index.files === undefined ? note : resolveFileTarget(rawTarget, fromPath, index.files);
}

/** Whether `[[target]]` reads back as this target (`C#` does not: the `#` starts a heading). */
export function fitsWikilink(target: string): boolean {
  const [link] = extractWikilinks(`[[${target}]]`);
  return link !== undefined && link.target === target && link.length === target.length + 4 && link.anchor === null;
}

/**
 * The target that opens exactly the note at `path`: its name when `byName`
 * allows it, else its path without `.md`, else its full path. `resolve` is
 * the reading side; null when no wiki link can name the note.
 */
export function wikilinkTargetFor(
  path: string,
  byName: boolean,
  resolve: (target: string) => string | null,
): string | null {
  const forms = [path.replace(/\.md$/i, ''), path];
  const candidates = byName ? [fileNameOf(path).replace(NOTE_FILE, ''), ...forms] : forms;
  return candidates.find((target) => fitsWikilink(target) && resolve(target) === path) ?? null;
}

/** One registered vault's note index, for cross-vault resolution (E13-4). */
export interface VaultNoteIndex {
  vaultId: string;
  index: NoteIndex;
}

/** Where a wikilink points: the owning vault and the note path inside it. */
export interface LinkLocation {
  vaultId: string;
  path: string;
  /** True when the match came from another vault than the link's own. */
  fallback: boolean;
  /**
   * Further fallback vaults that also have a match (fallback only), in
   * search order. Non-empty = the link is ambiguous across vaults; the
   * location itself is the first match.
   */
  alsoIn: string[];
}

/**
 * Resolves a link against its OWN vault first and, only when that finds
 * nothing and `fallback` is on, against the other vaults (E13-4).
 *
 * `vaults` is the full list in fallback order -- the caller puts the active
 * vault first (when it is not the link's own), then the registry order
 * (ADR-0051); the link's own vault is skipped in the fallback pass. Within
 * one vault the usual rules hold (`resolveLinkTarget`); a fallback vault
 * has no linking note, so no sibling preference applies there. A name found
 * in several fallback vaults opens the first and lists the rest in
 * `alsoIn`. An empty target is the linking note itself (own vault only).
 */
export function resolveWikilinkAcrossVaults(
  rawTarget: string,
  fromVaultId: string,
  fromPath: string | null,
  vaults: readonly VaultNoteIndex[],
  fallback: boolean,
): LinkLocation | null {
  const own = vaults.find((v) => v.vaultId === fromVaultId);
  if (own !== undefined) {
    const path = resolveLinkTarget(rawTarget, fromPath, own.index);
    if (path !== null) {
      return { vaultId: fromVaultId, path, fallback: false, alsoIn: [] };
    }
  }
  if (!fallback || rawTarget.trim() === '') {
    return null;
  }
  const others = vaults.filter(({ vaultId }) => vaultId !== fromVaultId);
  return firstOf(others, (index) => resolveIn(rawTarget, null, index.kept ?? index)) ?? firstOf(others, (index) => resolveIn(rawTarget, null, index));
}

function firstOf(vaults: readonly VaultNoteIndex[], resolve: (index: NoteIndex) => string | null): LinkLocation | null {
  const [first, ...more] = vaults.flatMap(({ vaultId, index }) => {
    const path = resolve(index);
    return path === null ? [] : [{ vaultId, path }];
  });
  return first === undefined ? null : { ...first, fallback: true, alsoIn: more.map(({ vaultId }) => vaultId) };
}
