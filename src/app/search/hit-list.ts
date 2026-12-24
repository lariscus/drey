/** What the Search panel does to a list of hits before it draws them: the hits of open tabs come in, one group per note. No DOM. */
import type { HitMark, SectionHit } from '../../../shared/plugin-api/renderer';
import { compareSectionHits } from '../../../shared/section-search-page';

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

/** One run of a hit's text: plain, or a match with the kind of its mark. */
export interface MarkedPart {
  readonly text: string;
  readonly mark?: HitMark;
}

/** A text cut at its marks. */
export function markedParts(text: string, marks: readonly HitMark[] = []): MarkedPart[] {
  const parts: MarkedPart[] = [];
  let done = 0;
  for (const mark of marks) {
    parts.push({ text: text.slice(done, mark.from) }, { text: text.slice(mark.from, mark.to), mark });
    done = mark.to;
  }
  return [...parts, { text: text.slice(done) }].filter((part) => part.text !== '');
}

/** How much stands before the first match: the panel shows two lines, and the match must be in them. */
const LEAD = 28;

/** The snippet as the panel's two lines show it: a long beginning is cut to its last words. */
export function shownSnippet(hit: Pick<SectionHit, 'snippet' | 'marks'>): MarkedPart[] {
  const parts = markedParts(hit.snippet, hit.marks);
  const lead = parts[0];
  if (lead === undefined || lead.mark !== undefined || parts.length === 1 || lead.text.length <= LEAD) {
    return parts;
  }
  const tail = lead.text.slice(-LEAD);
  const space = tail.indexOf(' ');
  // Without a word's end in it: not from the second half of a character on.
  const from = space === -1 || space === tail.length - 1 ? (/^[\udc00-\udfff]/.test(tail) ? 1 : 0) : space + 1;
  return [{ text: `…${tail.slice(from)}` }, ...parts.slice(1)];
}

/** A file path split for a group head: the name and the folder around it. */
export function splitPath(path: string): { name: string; folder: string } {
  const cut = path.lastIndexOf('/');
  return cut === -1
    ? { name: path, folder: '' }
    : { name: path.slice(cut + 1), folder: path.slice(0, cut) };
}
