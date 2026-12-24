import type { SectionSearchPage, TagSearchQuery } from '../../shared/plugin-api';
import type { NoteReplacement, SearchableSection } from '../../shared/section-search';

/** One note for the worker. Its sections come along once; afterwards `key` stands for them. */
export interface PatternFile {
  readonly key: number;
  readonly vaultId: string;
  readonly path: string;
  readonly records?: readonly SearchableSection[];
}

export interface PageBounds {
  readonly offset: number;
  readonly limit: number;
  readonly withText: boolean;
}

export type PatternCall =
  | { readonly op: 'page'; readonly query: TagSearchQuery; readonly files: readonly PatternFile[]; readonly bounds: PageBounds }
  | { readonly op: 'lines'; readonly source: string; readonly flags: string; readonly text: string }
  | { readonly op: 'replace'; readonly query: TagSearchQuery; readonly path: string; readonly text: string; readonly replacement: string };

export type PatternAnswer<C extends PatternCall> = C extends { op: 'page' } ? SectionSearchPage : C extends { op: 'lines' } ? readonly number[] : NoteReplacement;

export type PatternResponse = { readonly ok: true; readonly result: PatternAnswer<PatternCall> } | { readonly ok: false; readonly error: string };
