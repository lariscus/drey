import type { HitMark, TagSearchHit, TagSearchQuery } from '../plugin-api/search-types.js';

export type { HitMark, TagSearchHit, TagSearchQuery };

/** A section the matcher can search. */
export interface SearchableSection {
  path: string;
  heading: string;
  /** What the query is held against instead of `heading`, where the two differ. A beginning of it. */
  matchHeading?: string;
  /** `heading` is the file's name: the part before the first heading. */
  namedByFile?: boolean;
  /** 1 to 6, 0 for the part before the first heading. */
  level?: number;
  /** Only on a note's first section: the frontmatter the note opens with, and how many lines it takes. */
  frontmatter?: { readonly yaml: string; readonly lines: number };
  line: number;
  tags: readonly string[];
  text: string;
  /** Where `text` begins in the note: its line (from 1), and the indent it was cut from there. Absent: the next line. */
  textLine?: number;
  textColumn?: number;
  /** Heading and text as `foldText` gives them, kept with the record (`foldedHayOf`). Absent: made for each query. */
  foldedHay?: string;
}
