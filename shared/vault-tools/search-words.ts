/** The word and regular-expression half of `vault_search`: it opens the notes and returns lines with their numbers. */
import { findLines, matchingLines, type LineHit } from '../note-search';
import { assertOneName, unsavedKey, unsavedTexts } from './current-text';
import { gatedSummary } from './gated-summary';
import { isUnder, type ResolvedVaults, type ScopedVault, type ToolScope } from './scope';
import { openGaps, SearchGaps } from './search-gaps';
import { fail, ok, plural, type McpToolResult, type VaultToolDeps } from './types';

/** Bounds of one scan — a single-user local tool, but still bounded. */
const SCAN_MAX_FILES = 2000;
const SCAN_MAX_CHARS_PER_FILE = 512 * 1024;
const LINE_MAX_CHARS = 240;

export function clip(line: string): string {
  const trimmed = line.trimEnd();
  return trimmed.length > LINE_MAX_CHARS ? `${trimmed.slice(0, LINE_MAX_CHARS)}…` : trimmed;
}

/** The hits of one file as text: the path and heading, then `line: text` rows with their context. */
function formatFile(
  label: string,
  content: string,
  hits: readonly LineHit[],
  context: number,
): string[] {
  const lines = content.split('\n');
  const out: string[] = [];
  let heading: string | null = null;
  let printedUpTo = 0;
  const matched = new Set(hits.map((hit) => hit.line));
  for (const hit of hits) {
    if (hit.heading !== heading) {
      heading = hit.heading;
      out.push(heading === '' ? label : `${label} — ${heading}`);
      printedUpTo = 0;
    }
    const from = Math.max(printedUpTo + 1, hit.line - context);
    const to = Math.min(lines.length, hit.line + context);
    if (context > 0 && printedUpTo > 0 && from > printedUpTo + 1) {
      out.push('  …');
    }
    for (let line = from; line <= to; line++) {
      out.push(`  ${line}${matched.has(line) ? ':' : '-'} ${clip(lines[line - 1])}`);
    }
    printedUpTo = Math.max(printedUpTo, to);
  }
  return out;
}

export function describeQuery(query: string, tags: readonly string[], isRegex: boolean): string {
  const parts = [
    ...(query !== '' ? [isRegex ? `/${query}/` : `"${query}"`] : []),
    ...tags.map((tag) => `#${tag}`),
  ];
  return parts.join(' ');
}

export interface WordSearch {
  readonly deps: VaultToolDeps;
  readonly scope: ToolScope;
  readonly resolved: ResolvedVaults;
  readonly folder: string;
  /** Most matching lines of the answer. */
  readonly limit: number;
  /** Lines shown before and after each. */
  readonly context: number;
  readonly query: string;
  /** The lines on vaults that are not there. */
  readonly gone: readonly string[];
  readonly how: { readonly kind: 'regex'; readonly regex: RegExp } | Extract<Parameters<typeof findLines>[1], { kind: 'words' }>;
}

interface NoteHits {
  readonly vault: ScopedVault;
  readonly file: string;
  readonly content: string;
  readonly hits: readonly LineHit[];
}

/** What the search has found and left out so far. */
interface Found {
  readonly out: string[];
  readonly gated: string[];
  readonly gaps: SearchGaps;
  /** Hits in other forms of the words, shown after all others if there is room. */
  readonly forms: NoteHits[];
  lines: number;
  scanned: number;
  capped: boolean;
}

/** The files a scan covers in one vault: one file when the search names one, the notes under its folder otherwise. */
async function scanFiles({ deps, scope, folder: target }: Pick<WordSearch, 'deps' | 'scope' | 'folder'>, vault: ScopedVault): Promise<{ files: string[]; held: string[]; unread: readonly string[] }> {
  const listing = (await deps.vault.searchableNotes?.(vault.id)) ?? { paths: await deps.vault.listMarkdownFiles(vault.id), unread: [] };
  const notes = listing.paths
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => !scope.isProtected(file, vault.id) && !scope.isDenied(file, vault.id));
  let picked: string[];
  if (target !== '' && notes.includes(target)) {
    picked = [target];
  } else {
    picked = notes.filter((file) => isUnder(file, target));
    if (picked.length === 0 && target !== '' && /\.[a-z0-9]+$/i.test(target)) {
      // A single file that is not in the listing (a .txt, a .json, a note git ignores): search it as it is.
      picked = scope.isProtected(target, vault.id) || scope.isDenied(target, vault.id) ? [] : [target];
    }
  }
  // req-817: a file of a folder the gate holds back is not searched; its folder is named at the end.
  const released = (file: string): boolean => scope.isReleased(vault.id, file);
  return { files: picked.filter(released), held: picked.filter((file) => !released(file)), unread: listing.unread };
}

/** The notes under the search's folder that the gate holds back; none of a vault that cannot be listed. */
export async function heldNotes(search: Pick<WordSearch, 'deps' | 'scope' | 'folder'>, vault: ScopedVault): Promise<readonly string[]> {
  return (await scanFiles(search, vault).catch(() => ({ held: [] }))).held;
}

/** What the disk answers where there is no such file, or a folder of that name. */
const NO_FILE = new Set(['ENOENT', 'ENOTDIR', 'EISDIR']);

/** Whether the disk failed to give a file that is there. A refusal is no failure: a closed file stays unmentioned. */
function isReadFailure(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && !NO_FILE.has(code);
}

/** The note's text, from its tab when that holds unsaved text; null when there is none to search. */
async function textOf(search: WordSearch, vault: ScopedVault, file: string, unsaved: ReadonlyMap<string, string>, gaps: SearchGaps): Promise<string | null> {
  if ((await search.scope.readRefusal(vault.id, file, false)) !== null) {
    return null;
  }
  const buffer = unsaved.get(unsavedKey(vault.id, file));
  try {
    if (buffer !== undefined) {
      await assertOneName(search.deps, vault.id, file);
      return buffer;
    }
    return (await search.deps.vault.readFile(file, vault.id)).content.replace(/\r\n/g, '\n');
  } catch (error) {
    if (isReadFailure(error)) {
      gaps.placesUnread(vault, 1);
    }
    return null;
  }
}

/** Finds the hits of one note. Those that hold the words as asked are shown at once, the others wait. */
async function addHits(search: WordSearch, vault: ScopedVault, file: string, whole: string, found: Found): Promise<void> {
  found.scanned++;
  if (whole.length > SCAN_MAX_CHARS_PER_FILE) {
    found.gaps.noteCut();
  }
  const content = whole.slice(0, SCAN_MAX_CHARS_PER_FILE);
  const { how, deps } = search;
  const hits = findLines(content, how.kind === 'words' ? how : { kind: 'lines', lines: await (deps.matchLines ?? matchingLines)(content, how.regex) });
  const forms = hits.filter(({ form }) => form === true);
  if (forms.length > 0 && found.forms.length < search.limit) {
    found.forms.push({ vault, file, content, hits: forms });
  }
  await showHits(search, { vault, file, content, hits: hits.filter(({ form }) => form !== true) }, found);
}

/** Shows the hits of one note; the limit may be reached in it. */
async function showHits(search: WordSearch, { vault, file, content, hits: all }: NoteHits, found: Found): Promise<void> {
  let hits = all;
  // Judged again before a hit is shown: the way to the file may have become a link after the first look.
  if (hits.length === 0 || (await search.scope.readRefusal(vault.id, file, false)) !== null) {
    return;
  }
  if (found.lines + hits.length > search.limit) {
    hits = hits.slice(0, search.limit - found.lines);
    found.capped = true;
  }
  if (hits.length === 0) {
    return;
  }
  found.lines += hits.length;
  if (found.out.length > 0) {
    found.out.push('');
  }
  await search.scope.discloseText(vault.id, file);
  found.out.push(...formatFile(search.scope.label(vault, file, search.resolved.labelled), content, hits, search.context));
}

/** After the last note: the other forms, as far as the limit has room. */
async function showForms(search: WordSearch, found: Found): Promise<void> {
  const typed = found.out.length;
  for (const note of found.forms) {
    if (found.capped) {
      break;
    }
    await showHits(search, note, found);
  }
  if (found.out.length > typed) {
    found.out.splice(typed, typed === 0 ? 0 : 1, ...(typed === 0 ? [] : ['']), 'Other forms of the words:', '');
  }
}

/** Searches one vault; false when it could not be listed. */
async function searchVault(search: WordSearch, vault: ScopedVault, unsaved: ReadonlyMap<string, string>, found: Found): Promise<boolean> {
  const { scope, resolved, folder } = search;
  const listed = await scanFiles(search, vault).catch(() => null);
  if (listed === null) {
    if (scope.mayReadVault(vault.id)) {
      found.gaps.vaultUnread(vault);
    }
    return false;
  }
  found.gated.push(...gatedSummary(scope, vault, listed.held, resolved.labelled));
  found.gaps.placesUnread(vault, openGaps(scope, vault.id, listed.unread, folder));
  found.gaps.notSearched(Math.max(0, listed.files.length - SCAN_MAX_FILES));
  for (const file of listed.files.slice(0, SCAN_MAX_FILES)) {
    const text = await textOf(search, vault, file, unsaved, found.gaps);
    if (text !== null) {
      await addHits(search, vault, file, text, found);
    }
    if (found.capped) {
      break;
    }
  }
  return true;
}

/** What an answer without a hit says. */
function nothingFound({ folder, query, how }: WordSearch, { gated, gaps, scanned }: Found): string {
  if (scanned > 0) {
    const all = how.kind === 'words' && how.terms.length > 1 ? ' (all of them must occur in one section)' : '';
    return `No matches for ${describeQuery(query, [], how.kind === 'regex')} in ${plural(scanned, 'file')}. Try other or fewer words${all}.`;
  }
  const where = folder === '' ? '' : ` under "${folder}"`;
  if (gated.length > 0) {
    return `No allowed notes to search${where}.`;
  }
  return gaps.unreadable
    ? `No notes could be searched${where}.`
    : `No notes to search${where} — check the path with vault_list${folder === '' ? '' : ' (of what git ignores, only a file named in `path` is searched)'}.`;
}

export async function searchByWords(search: WordSearch): Promise<McpToolResult> {
  const { deps, resolved } = search;
  // What an open tab holds unsaved is searched in place of its file, so
  // the line numbers match what vault_read shows next.
  const unsaved = await unsavedTexts(deps);
  const found: Found = { out: [], gated: [], gaps: new SearchGaps(SCAN_MAX_CHARS_PER_FILE), forms: [], lines: 0, scanned: 0, capped: false };
  let listed = 0;
  for (const vault of resolved.vaults) {
    listed += (await searchVault(search, vault, unsaved, found)) ? 1 : 0;
    if (found.capped) {
      break;
    }
  }
  if (!found.capped) {
    await showForms(search, found);
  }
  const missing = [...found.gaps.lines(), ...search.gone];
  if (listed === 0 && missing.length > 0) {
    return fail(['Error: no notes could be searched.', ...missing].join('\n'));
  }
  const tail = [...(missing.length === 0 ? [] : ['', ...missing]), ...(found.gated.length === 0 ? [] : ['', '[searched allowed folders only]', ...found.gated])];
  if (found.lines === 0) {
    return ok([nothingFound(search, found), ...tail].join('\n'));
  }
  return ok(
    [
      `${plural(found.lines, 'matching line')} for ${describeQuery(search.query, [], search.how.kind === 'regex')}:`,
      '',
      ...found.out,
      ...(found.capped ? ['', `[stopped at ${found.lines} lines — narrow with \`path\`, more words or \`tags\`, or raise \`max_results\`]`] : []),
      ...tail,
    ].join('\n'),
  );
}
