import type { SectionHit, SectionSearchPage, SectionSearchPageRequest, SectionSearchScope, TagSearchHit } from '../../shared/plugin-api';
import type { NoteRef } from '../../shared/note-changes/file-changes';
import { pageBounds } from '../../shared/section-search-page';
import { replaceInNote, sectionRecordsFor, type NoteReplacement, type TagSearchQuery } from '../../shared/section-search';
import type { PatternRunner } from './pattern-runner';
import { orderedFiles, pageOf, type PageContext, type ScopedFile, type SectionSource } from './section-pages';

/** A text of the window that is searched or changed as it stands there, not as its file is. */
export interface NoteText extends NoteRef {
  readonly text: string;
}

/**
 * Every search and replace over the notes: plain words here, a regular expression on the thread that can be ended. Without
 * a runner (a unit spec) both run here.
 */
export class SectionSearch {
  constructor(
    private readonly index: SectionSource,
    private readonly patterns: PatternRunner | null,
  ) {}

  /** One page. The first page of a list replaces one that is still being made for an older text. */
  page(query: TagSearchQuery, scope: SectionSearchScope | undefined, request: SectionSearchPageRequest, context: PageContext): Promise<SectionSearchPage> {
    const bounds = { ...pageBounds(request), withText: request.withText === true };
    const first = bounds.offset === 0 && !bounds.withText;
    return this.over(orderedFiles(this.index, scope, context, request), query, bounds, first ? 'list' : undefined);
  }

  /** Every hit with its text. */
  async all(query: TagSearchQuery, scope: SectionSearchScope | undefined, activeVaultId: string | null): Promise<TagSearchHit[]> {
    const files = orderedFiles(this.index, scope, { activeVaultId });
    const { hits } = await this.over(files, query, { offset: 0, limit: Infinity, withText: true });
    return hits.map((hit) => ({ ...hit, text: hit.text ?? '' }));
  }

  /** The hits in texts of the window. */
  async texts(query: TagSearchQuery, notes: readonly NoteText[]): Promise<readonly SectionHit[]> {
    const files = notes.map(({ vaultId, path, text }) => ({ vaultId, path, records: sectionRecordsFor(path, text) }));
    return (await this.over(files, query, { offset: 0, limit: Infinity, withText: true }, 'texts')).hits;
  }

  replaceIn(path: string, text: string, query: TagSearchQuery, replacement: string): Promise<NoteReplacement> {
    return this.patterns !== null && query.match?.regex === true
      ? this.patterns.run({ op: 'replace', query, path, text, replacement })
      : Promise.resolve(replaceInNote(path, text, query, replacement));
  }

  private over(files: readonly ScopedFile[], query: TagSearchQuery, bounds: Parameters<typeof pageOf>[2], lane?: string): Promise<SectionSearchPage> {
    return this.patterns !== null && query.match?.regex === true
      ? this.patterns.run({ op: 'page', query, files: this.patterns.files(files), bounds }, lane)
      : Promise.resolve(pageOf(files, query, bounds));
  }
}
