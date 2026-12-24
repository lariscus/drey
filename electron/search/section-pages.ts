/**
 * The pages of a section search: one page of hits with their snippets, and the size of the whole result. Reads the
 * sections per file, and shapes a hit only for the page asked for.
 */
import type { SectionHit, SectionSearchPage, SectionSearchPageRequest, SectionSearchScope } from '../../shared/plugin-api';
import { createFileFilter } from '../../shared/section-search-page';
import { compileSectionMatcher, type SearchableSection, type TagSearchQuery } from '../../shared/section-search';
import type { PageBounds } from './pattern-worker-protocol';

/** What a search reads of the index: the records per file of each vault in a scope. */
export interface SectionSource {
  filesInScope(
    scope: SectionSearchScope | undefined,
    activeVaultId: string | null,
  ): readonly { vaultId: string; files: ReadonlyMap<string, readonly SearchableSection[]> }[];
}

export interface ScopedFile {
  readonly vaultId: string;
  readonly path: string;
  readonly records: readonly SearchableSection[];
}

/** What a page needs to know beside its request. */
export interface PageContext {
  readonly activeVaultId: string | null;
  /** A vault's chats folder, for `excludeChats`. */
  readonly chatsDirOf: (vaultId: string) => string;
}

const byName = new Intl.Collator();

/** The files of a scope in the order of the hits: path, then vault id (a file's records are in line order). */
export function orderedFiles(
  source: SectionSource,
  scope: SectionSearchScope | undefined,
  context: Pick<PageContext, 'activeVaultId'> & Partial<PageContext>,
  request: SectionSearchPageRequest = {},
): ScopedFile[] {
  const keep = createFileFilter(request, context.chatsDirOf ?? (() => ''));
  const files: ScopedFile[] = [];
  for (const { vaultId, files: byPath } of source.filesInScope(scope, context.activeVaultId)) {
    for (const [path, records] of byPath) {
      if (keep(vaultId, path)) {
        files.push({ vaultId, path, records });
      }
    }
  }
  return files.sort((a, b) => byName.compare(a.path, b.path) || byName.compare(a.vaultId, b.vaultId));
}

/** One page over the files: every section is matched, for the total and the file count cover the whole result. */
export function pageOf(files: readonly ScopedFile[], query: TagSearchQuery, { offset, limit, withText }: PageBounds): SectionSearchPage {
  const matcher = compileSectionMatcher(query);
  const hits: SectionHit[] = [];
  let total = 0;
  let withHits = 0;
  for (const file of matcher === null ? [] : files) {
    const before = total;
    for (const record of file.records) {
      if (!matcher!.matches(record)) {
        continue;
      }
      if (total >= offset && hits.length < limit) {
        hits.push({ ...matcher!.hit(record), vaultId: file.vaultId, ...(withText ? { text: record.text } : {}) });
      }
      total++;
    }
    withHits += total > before ? 1 : 0;
  }
  return { hits, total, files: withHits };
}
