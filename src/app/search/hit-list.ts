/**
 * What the Search panel does to a list of hits before showing it: fold
 * the unsaved buffers of open tabs in, and group per file. No DOM.
 */
import { compileSearchPattern } from '../../../shared/search-pattern';
import type { SectionHit, TagSearchHit, TagSearchQuery } from '../../../shared/plugin-api/renderer';
import { compareSectionHits } from '../../../shared/section-search-page';
import { runTagSearch } from '../../../shared/section-search/search';
import { sectionRecordsFor } from '../../../shared/section-search/section-records';

/** An open tab with unsaved text, as far as the search needs it. */
export interface DirtyDoc {
  readonly path: string;
  readonly vaultId: string | null;
  readonly buffer: string;
}

/**
 * What the dirty tabs' unsaved text matches (marked `unsaved`), sorted by
 * path, vault, line. Their files are left out of the disk pages (D-163),
 * so these stand in for them.
 */
export function searchOpenBuffers(dirty: readonly DirtyDoc[], query: TagSearchQuery): TagSearchHit[] {
  const hits: TagSearchHit[] = [];
  for (const doc of dirty) {
    for (const hit of runTagSearch(sectionRecordsFor(doc.path, doc.buffer), query)) {
      hits.push({ ...hit, unsaved: true, vaultId: doc.vaultId ?? undefined });
    }
  }
  return hits.sort(compareSectionHits);
}

/**
 * The loaded disk hits with the buffer hits folded in at their place in
 * the order (path, vault, line). While pages remain, a buffer hit that
 * sorts after the last loaded disk hit waits for the page it belongs to.
 */
export function mergeLoadedHits(
  disk: readonly SectionHit[],
  buffer: readonly SectionHit[],
  complete: boolean,
): SectionHit[] {
  const last = disk.at(-1);
  const shown = complete || last === undefined ? buffer : buffer.filter((hit) => compareSectionHits(hit, last) <= 0);
  if (shown.length === 0) {
    return [...disk];
  }
  return [...disk, ...shown].sort(compareSectionHits);
}

export interface HitGroup {
  /** `vaultId path` — one group per file per vault. */
  readonly key: string;
  readonly path: string;
  readonly vaultId: string | null;
  readonly hits: SectionHit[];
}

/** The hits per file, files sorted by path; hits keep their order. */
export function groupHits(hits: readonly SectionHit[]): HitGroup[] {
  const groups = new Map<string, { path: string; vaultId: string | null; hits: SectionHit[] }>();
  for (const hit of hits) {
    const key = `${hit.vaultId ?? ''} ${hit.path}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { path: hit.path, vaultId: hit.vaultId ?? null, hits: [] };
      groups.set(key, group);
    }
    group.hits.push(hit);
  }
  return [...groups.entries()]
    .map(([key, group]) => ({ key, ...group }))
    .sort((a, b) => a.path.localeCompare(b.path) || (a.key < b.key ? -1 : 1));
}

/** One run of a snippet: plain text, or a match to mark. */
export interface SnippetPart {
  readonly text: string;
  readonly mark: boolean;
}

/**
 * Splits a hit's snippet into plain and matched runs for the panel's mark.
 * The tags are marked, and text mode marks every occurrence of each term (case as the query's match
 * option says); regex mode marks what the pattern matches. A snippet the
 * query cannot be applied to comes back as one plain run.
 */
export function snippetParts(snippet: string, query: TagSearchQuery): SnippetPart[] {
  const escaped = (term: string): string => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const text = query.text.trim();
  const tags = query.tags.map((tag) => `#${escaped(tag.replace(/^#/, ''))}(?![\\p{L}\\p{N}_-])`);
  const terms = query.match?.regex === true ? [text] : text.split(/\s+/).map(escaped);
  const source = [...terms.filter((term) => term !== ''), ...tags].join('|');
  if (source === '') {
    return [{ text: snippet, mark: false }];
  }
  const pattern = compileSearchPattern(source, { caseSensitive: query.match?.caseSensitive === true, global: true });
  if (!pattern.ok) {
    return [{ text: snippet, mark: false }];
  }
  const parts: SnippetPart[] = [];
  let last = 0;
  for (const match of snippet.matchAll(pattern.regex)) {
    if (match[0] === '') {
      continue;
    }
    const at = match.index ?? 0;
    if (at > last) {
      parts.push({ text: snippet.slice(last, at), mark: false });
    }
    parts.push({ text: match[0], mark: true });
    last = at + match[0].length;
  }
  if (last < snippet.length) {
    parts.push({ text: snippet.slice(last), mark: false });
  }
  return parts.length > 0 ? parts : [{ text: snippet, mark: false }];
}

/** How much of the line stands before the first match: the panel cuts the line at its end, and the match must be in what shows. */
const LEAD = 14;

/** The runs as the panel's one line shows them: a long lead is cut to its last words, so the first match is in view. */
export function shownParts(parts: readonly SnippetPart[]): readonly SnippetPart[] {
  const [lead, ...rest] = parts;
  if (lead === undefined || lead.mark || rest.length === 0 || lead.text.length <= LEAD) {
    return parts;
  }
  const tail = lead.text.slice(-LEAD);
  const word = tail.indexOf(' ');
  return [{ text: `…${tail.slice(word === -1 || word === tail.length - 1 ? 0 : word + 1)}`, mark: false }, ...rest];
}

/** A file path split for a group head: the name and the folder around it. */
export function splitPath(path: string): { name: string; folder: string } {
  const cut = path.lastIndexOf('/');
  return cut === -1
    ? { name: path, folder: '' }
    : { name: path.slice(cut + 1), folder: path.slice(0, cut) };
}
