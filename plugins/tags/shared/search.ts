import { splitSections } from '../../../shared/heading-sections.js';
import { sectionRecordsFor } from './section-records.js';
import { DEFAULT_CHATS_DIR, isChatNotePath } from '../../../shared/structural-folders.js';
import { compileSearchPattern } from '../../../shared/search-pattern';

/**
 * The tag search matcher: given the tagged sections and a query, return the
 * sections where **every** requested tag is present and **every** free-text
 * term appears (in the section body or its heading), each with a compact
 * snippet. Pure -- `electron/tags` feeds it the index, the renderer's
 * search panel renders the hits.
 */

/** A section the matcher can search. `SectionRecord` (electron) satisfies this. */
export interface SearchableSection {
  path: string;
  heading: string;
  /** What the query is held against instead of `heading`, where the two differ. */
  matchHeading?: string;
  line: number;
  tags: readonly string[];
  text: string;
  /**
   * `${heading}\n${text}` lower-cased, kept with the record (D-163) so a
   * case-insensitive query does not lower-case the vault again. Absent =
   * computed per query.
   */
  lowerHay?: string;
}

export interface TagSearchQuery {
  /** Tags that must all be present in a section (AND). */
  tags: readonly string[];
  /** Free text; whitespace-split into terms that must all appear. */
  text: string;
  /**
   * Matcher flags (milestone 33, structurally the SDK's `TextMatchOptions`).
   * Absent = the historical behavior: case-insensitive substring terms.
   */
  match?: {
    caseSensitive?: boolean;
    wholeWord?: boolean;
    regex?: boolean;
  };
}

export interface TagSearchHit {
  path: string;
  heading: string;
  /** 1-based line the section starts on -- where a click should land. */
  line: number;
  /** ~240-char window around the first match, whitespace collapsed. */
  snippet: string;
  /** The full section body (heading excluded) -- used by the doc export. */
  text: string;
  /**
   * Set by the renderer when the hit comes from an open tab's unsaved
   * buffer rather than the file on disk.
   */
  unsaved?: boolean;
  /**
   * The hit's vault id (milestone 33, mirrors the SDK's
   * `TagSearchHit.vaultId`): the per-vault index stamps every on-disk hit,
   * so a cross-vault click opens the right file.
   */
  vaultId?: string;
}

export { isChatNotePath };

/**
 * The Search panel's "Include chats" view filter: chat transcripts stay
 * indexed, but drop out of a result list unless the user asked for them:
 * a transcript repeats the questions and crowds out the notes.
 * `chatsDirs` maps a vault id to its chats folder (req-599); a vault it
 * does not list uses `chats`.
 */
export function filterChatHits<T extends { path: string; vaultId?: string }>(
  hits: readonly T[],
  includeChats: boolean,
  chatsDirs: ReadonlyMap<string, string> = new Map(),
): T[] {
  return includeChats
    ? [...hits]
    : hits.filter((hit) => !isChatNotePath(hit.path, (hit.vaultId !== undefined ? chatsDirs.get(hit.vaultId) : undefined) ?? DEFAULT_CHATS_DIR));
}

/** Vault id → chats folder, from a vault list (`VaultStatus.chatsDir`, SDK 1.99). */
export function chatsDirsOf(vaults: readonly { id: string; chatsDir?: string }[]): ReadonlyMap<string, string> {
  return new Map(vaults.flatMap((vault) => (vault.chatsDir !== undefined ? [[vault.id, vault.chatsDir] as const] : [])));
}

const SNIPPET_WINDOW = 240;
const SNIPPET_LEAD = 60;

/** How the free-text half of a query matches: ready, or a compile error. */
export type TextMatcher =
  | { ok: true; matches: (hay: string) => boolean }
  | { ok: false; error: string };

/** A whole word neither follows nor precedes one of these; a combining mark belongs to its letter. */
const WORD_CHAR = String.raw`[\p{L}\p{M}\p{N}_]`;

const wordPattern = (term: string): string => `(?<!${WORD_CHAR})${escapeRegex(term)}(?!${WORD_CHAR})`;

/**
 * Builds the free-text matcher for a query (milestone 33). Plain mode:
 * whitespace-split terms, each a case-insensitive substring (historical) or,
 * with `wholeWord`, a Unicode word-boundary-wrapped pattern; `caseSensitive`
 * keeps the original case. Regex mode: the WHOLE trimmed text is one
 * pattern (`u` flag; case-insensitive unless `caseSensitive`; `wholeWord`
 * is ignored — the pattern authors its own boundaries). An invalid pattern
 * surfaces as `{ ok: false, error }` — callers show it, they don't swallow
 * it.
 */
export function buildTextMatcher(query: TagSearchQuery): TextMatcher {
  const text = query.text.trim();
  const caseSensitive = query.match?.caseSensitive === true;
  const wholeWord = query.match?.wholeWord === true;

  if (query.match?.regex === true) {
    if (text === '') {
      return { ok: true, matches: () => true };
    }
    const pattern = compileSearchPattern(text, { caseSensitive });
    return pattern.ok ? { ok: true, matches: (hay) => pattern.regex.test(hay) } : pattern;
  }

  const terms = (caseSensitive ? text : text.toLowerCase())
    .split(/\s+/)
    .filter((t) => t !== '');
  if (terms.length === 0) {
    return { ok: true, matches: () => true };
  }

  if (!wholeWord) {
    return { ok: true, matches: (hay) => terms.every((term) => hay.includes(term)) };
  }

  // No `g` flag: `test()` would carry `lastIndex` across calls/haystacks.
  const patterns = terms.map((term) => new RegExp(wordPattern(term), `u${caseSensitive ? '' : 'i'}`));
  return { ok: true, matches: (hay) => patterns.every((re) => re.test(hay)) };
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A query compiled once for many sections (D-163): `matches` says whether
 * one section is a hit, `hit` shapes it without its text — the snippet is
 * built only here, so a caller that pages builds snippets for its page
 * alone. `null` when the query searches for nothing or its regex does not
 * compile.
 */
export interface SectionMatcher {
  matches(section: SearchableSection): boolean;
  hit(section: SearchableSection): Omit<TagSearchHit, 'text'>;
}

export function compileSectionMatcher(query: TagSearchQuery): SectionMatcher | null {
  const tags = dedupeLower(query.tags);
  const matcher = buildTextMatcher(query);
  // A query whose regex does not compile matches nothing — callers
  // pre-validate through `buildTextMatcher` and show the error instead.
  if (!matcher.ok) {
    return null;
  }
  const terms = query.text
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '');

  // Nothing to search for.
  if (tags.length === 0 && terms.length === 0) {
    return null;
  }

  const needles = [...terms, ...tags.map((t) => `#${t}`)];
  const caseSensitive = query.match?.caseSensitive === true;
  return {
    matches: (section) => {
      // A requested tag matches exactly OR as the parent of a nested tag:
      // searching `#project` also returns `#project/frontend` sections.
      if (tags.length > 0) {
        const sectionTags = new Set(section.tags.map((t) => t.toLowerCase()));
        if (!tags.every((t) => tagSetMatches(sectionTags, t))) {
          return false;
        }
      }
      return matcher.matches(caseSensitive ? hayOf(section) : lowerHayOf(section));
    },
    hit: (section) => ({
      path: section.path,
      heading: section.heading,
      line: section.line,
      snippet: makeSnippet(section.text, needles),
    }),
  };
}

function hayOf(section: SearchableSection): string {
  return `${section.matchHeading ?? section.heading}\n${section.text}`;
}

/** The section's lower-cased haystack: the one kept with the record, else computed. */
function lowerHayOf(section: SearchableSection): string {
  return section.lowerHay ?? hayOf(section).toLowerCase();
}

export function runTagSearch(
  sections: readonly SearchableSection[],
  query: TagSearchQuery,
): TagSearchHit[] {
  const matcher = compileSectionMatcher(query);
  if (matcher === null) {
    return [];
  }
  const hits: TagSearchHit[] = [];
  for (const section of sections) {
    if (matcher.matches(section)) {
      hits.push({ ...matcher.hit(section), text: section.text });
    }
  }
  hits.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return hits;
}

/** 1-based inclusive line range (a section's heading line through its body). */
export interface LineRange {
  start: number;
  end: number;
}

/**
 * Applies the query's replacement to the given line ranges (milestone 33's
 * cross-file replace). Only occurrences INSIDE the ranges are touched — the
 * sections the search matched, never the rest of the file — and the ranges
 * are applied as a batch (a replacement that itself contains a search term
 * cannot be re-replaced). Line-level by design: a pattern that would span a
 * line break matches for the search but is not replaced.
 *
 * Returns the new line array plus the total occurrence count, or the
 * matcher's compile error.
 */
export function replaceInRanges(
  lines: readonly string[],
  query: TagSearchQuery,
  replacement: string,
  ranges: readonly LineRange[],
): { ok: true; lines: string[]; occurrences: number } | { ok: false; error: string } {
  const matcher = buildTextMatcher(query);
  if (!matcher.ok) {
    return { ok: false, error: matcher.error };
  }

  const out = [...lines];
  let occurrences = 0;
  const caseSensitive = query.match?.caseSensitive === true;
  const wholeWord = query.match?.wholeWord === true;
  const regexMode = query.match?.regex === true;
  const text = query.text.trim();
  if (text === '') {
    return { ok: true, lines: out, occurrences: 0 };
  }

  for (const range of ranges) {
    for (let i = range.start - 1; i <= Math.min(range.end - 1, out.length - 1); i++) {
      const line = out[i];
      if (line === undefined) {
        continue;
      }
      const applied = applyToLine(line, query, replacement, { caseSensitive, wholeWord, regexMode });
      out[i] = applied.line;
      occurrences += applied.count;
    }
  }
  return { ok: true, lines: out, occurrences };
}

function applyToLine(
  line: string,
  query: TagSearchQuery,
  replacement: string,
  mode: { caseSensitive: boolean; wholeWord: boolean; regexMode: boolean },
): { line: string; count: number } {
  const flags = `gu${mode.caseSensitive ? '' : 'i'}`;

  if (mode.regexMode) {
    const pattern = compileSearchPattern(query.text.trim(), { caseSensitive: mode.caseSensitive, global: true });
    if (!pattern.ok) {
      return { line, count: 0 };
    }
    let count = 0;
    const replaced = line.replace(pattern.regex, () => {
      count++;
      return replacement;
    });
    return { line: replaced, count };
  }

  const terms = (mode.caseSensitive ? query.text.trim() : query.text.trim().toLowerCase())
    .split(/\s+/)
    .filter((t) => t !== '');
  // Matched as the search matches (lower-cased unless case-sensitive), replaced in the original line.
  const { folded, originAt } = mode.caseSensitive ? asIs(line) : foldKeepingPositions(line);
  const spans: Array<[number, number]> = [];
  for (const term of terms) {
    let re: RegExp;
    try {
      re = mode.wholeWord
        ? new RegExp(wordPattern(term), flags)
        : new RegExp(escapeRegex(term), flags);
    } catch {
      continue;
    }
    let m: RegExpExecArray | null;
    while ((m = re.exec(folded)) !== null) {
      const from = originAt[m.index]!;
      const to = originAt[m.index + m[0].length]!;
      // A match that covers only a part of one original character is none.
      if (from !== -1 && to !== -1) {
        spans.push([from, to]);
      }
      if (m.index === re.lastIndex) {
        break; // zero-width safety
      }
    }
  }
  if (spans.length === 0) {
    return { line, count: 0 };
  }
  spans.sort((a, b) => a[0] - b[0]);
  let rebuilt = '';
  let cursor = 0;
  let count = 0;
  for (const [from, to] of spans) {
    if (from < cursor) {
      continue; // overlapping term matches: first one wins
    }
    rebuilt += `${line.slice(cursor, from)}${replacement}`;
    cursor = to;
    count++;
  }
  rebuilt += line.slice(cursor);
  return { line: rebuilt, count };
}

/** A text to match in, and for each of its positions the one in the original (-1: inside a character). */
interface FoldedText {
  readonly folded: string;
  readonly originAt: readonly number[];
}

function asIs(text: string): FoldedText {
  return { folded: text, originAt: Array.from({ length: text.length + 1 }, (_, i) => i) };
}

/** `text` lower-cased; lower case can be longer than its original (İ), so positions are kept apart. */
function foldKeepingPositions(text: string): FoldedText {
  let folded = '';
  const originAt: number[] = [];
  let at = 0;
  for (const char of text) {
    const lower = char.toLowerCase();
    originAt.push(at, ...new Array<number>(lower.length - 1).fill(-1));
    folded += lower;
    at += char.length;
  }
  originAt.push(at);
  return { folded, originAt };
}

/**
 * A Markdown document listing the search hits: a header line describing the
 * query, then one `## <path>:<line>` section per hit followed by its full
 * text. Hits of more than one vault also name theirs. No LLM.
 */
export function formatSearchResultsDoc(
  query: TagSearchQuery,
  hits: readonly Pick<TagSearchHit, 'path' | 'line' | 'text' | 'vaultId'>[],
  vaultName: (vaultId: string) => string = (vaultId) => vaultId,
): string {
  const several = new Set(hits.map((hit) => hit.vaultId)).size > 1;
  const parts: string[] = [];
  const tags = query.tags.map((t) => `#${t.replace(/^#/, '')}`).join(' ');
  const text = query.text.trim();
  const queryDesc = [tags, text ? `"${text}"` : ''].filter((s) => s !== '').join(' + ');

  parts.push('# Search results');
  parts.push(
    `${queryDesc || '(everything)'} — ${hits.length} ${hits.length === 1 ? 'section' : 'sections'}`,
  );

  for (const hit of hits) {
    const vault = several && hit.vaultId !== undefined ? ` (${vaultName(hit.vaultId)})` : '';
    parts.push(`## ${hit.path}:${hit.line}${vault}`);
    parts.push(hit.text.trim());
  }

  return `${parts.join('\n\n')}\n`;
}

function makeSnippet(text: string, needles: readonly string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const { folded, originAt } = foldKeepingPositions(flat);

  let at = -1;
  for (const needle of needles) {
    let i = folded.indexOf(needle.toLowerCase());
    while (i > 0 && originAt[i] === -1) {
      i--;
    }
    if (i !== -1 && (at === -1 || originAt[i]! < at)) {
      at = originAt[i]!;
    }
  }

  if (at === -1) {
    return flat.length > SNIPPET_WINDOW ? `${flat.slice(0, SNIPPET_WINDOW).trimEnd()}…` : flat;
  }

  const start = Math.max(0, at - SNIPPET_LEAD);
  const end = Math.min(flat.length, start + SNIPPET_WINDOW);
  let snippet = flat.slice(start, end).trim();
  if (start > 0) {
    snippet = `…${snippet}`;
  }
  if (end < flat.length) {
    snippet = `${snippet}…`;
  }
  return snippet;
}

/**
 * Whether a tag set satisfies a single query tag: `wanted` is present
 * exactly, or a `wanted/…` nested tag is (label hierarchy) -- so a query
 * for `#project` is also matched by a `#project/frontend` tag. `tags` is
 * expected to be lower-cased already. Shared by the section search and the
 * Tasks panel filter so the "nested tag" rule stays single-sourced.
 */
export function tagSetMatches(tags: ReadonlySet<string>, wanted: string): boolean {
  if (tags.has(wanted)) {
    return true;
  }
  const prefix = `${wanted}/`;
  for (const t of tags) {
    if (t.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

function dedupeLower(values: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    const key = value.trim().toLowerCase().replace(/^#/, '');
    if (key !== '') {
      seen.add(key);
    }
  }
  return [...seen];
}

/** The change of one note's text. */
export interface ContentPatch {
  before: string;
  after: string;
  occurrences: number;
  /** Sections matched. */
  sections: number;
}

export interface NoteReplacement {
  /** Null when nothing is replaced (or the regex broke -- pre-validate through `buildTextMatcher` to show that). */
  patch: ContentPatch | null;
  /** Sections the search shows as matches in which nothing can be replaced. */
  unreplaced: number;
}

/**
 * The cross-file replace for ONE note (milestone 33): the sections the search
 * matches -- by the search's own records and matcher, computed fresh from THIS
 * content -- get the replacement applied within their line ranges; the rest of
 * the file is untouched. Line-level by design: a match found only through the
 * file name, or by a pattern spanning a line break, is shown but not replaced,
 * and counted in `unreplaced`. LF content expected; the caller handles CRLF
 * restore.
 */
export function replaceInNote(path: string, content: string, query: TagSearchQuery, replacement: string): NoteReplacement {
  const matcher = compileSectionMatcher(query);
  const records = matcher === null ? [] : sectionRecordsFor(path, content);
  const lines = content.split('\n');
  let after = lines;
  let occurrences = 0;
  let sections = 0;
  let unreplaced = 0;
  for (let i = 0; i < records.length; i++) {
    if (!matcher!.matches(records[i]!)) {
      continue;
    }
    const start = records[i]!.line;
    const end = i + 1 < records.length ? records[i + 1]!.line - 1 : Math.max(lines.length, start);
    const replaced = replaceInRanges(after, query, replacement, [{ start, end }]);
    if (!replaced.ok || replaced.occurrences === 0) {
      unreplaced++;
    } else {
      after = replaced.lines;
      occurrences += replaced.occurrences;
    }
    sections++;
  }
  const patch = occurrences === 0 ? null : { before: content, after: after.join('\n'), occurrences, sections };
  return { patch, unreplaced };
}

export function patchContent(path: string, content: string, query: TagSearchQuery, replacement: string): ContentPatch | null {
  return replaceInNote(path, content, query, replacement).patch;
}
