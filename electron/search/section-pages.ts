/**
 * The section index's paged answers (D-163, SDK 1.132): one page of a
 * search with snippets only. Reads the index's records per file; builds a
 * snippet only for a hit on the page.
 */
import type {
  SectionHit,
  SectionSearchPage,
  SectionSearchPageRequest,
  SectionSearchScope,
} from '../../shared/plugin-api';
import { createFileFilter, pageBounds } from '../../shared/section-search-page';
import { compileSectionMatcher } from '../../shared/section-search/search';
import type { TagSearchQuery } from '../../shared/section-search/search';
import type { SectionRecord } from './section-index';

/** What the pages read of the index: the records per file of each vault in a scope. */
export interface SectionSource {
  filesInScope(
    scope: SectionSearchScope | undefined,
    activeVaultId: string | null,
  ): readonly { vaultId: string; files: ReadonlyMap<string, readonly SectionRecord[]> }[];
}

interface ScopedFile {
  readonly vaultId: string;
  readonly path: string;
  readonly records: readonly SectionRecord[];
}

/** The files of a scope in result order: path, then vault id (a file's records are in line order). */
function orderedFiles(
  source: SectionSource,
  scope: SectionSearchScope | undefined,
  activeVaultId: string | null,
  keep: (vaultId: string, path: string) => boolean = () => true,
): ScopedFile[] {
  const files: ScopedFile[] = [];
  for (const { vaultId, files: byPath } of source.filesInScope(scope, activeVaultId)) {
    for (const [path, records] of byPath) {
      if (keep(vaultId, path)) {
        files.push({ vaultId, path, records });
      }
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path) || a.vaultId.localeCompare(b.vaultId));
}

/** Options of one page that are not part of the SDK request. */
export interface PageContext {
  readonly activeVaultId: string | null;
  /** A vault's chats folder, for `excludeChats`. */
  readonly chatsDirOf: (vaultId: string) => string;
}

/**
 * One page of a search: every section is matched (the total and the file
 * count cover the whole result), only the page's hits are shaped. Equal,
 * page after page, to the whole result ordered by path, vault id, line.
 */
export function searchSectionPage(
  source: SectionSource,
  query: TagSearchQuery,
  scope: SectionSearchScope | undefined,
  request: SectionSearchPageRequest,
  context: PageContext,
): SectionSearchPage {
  const matcher = compileSectionMatcher(query);
  if (matcher === null) {
    return { hits: [], total: 0, files: 0 };
  }
  const { offset, limit } = pageBounds(request);
  const withText = request.withText === true;
  const hits: SectionHit[] = [];
  let total = 0;
  let files = 0;
  for (const file of orderedFiles(source, scope, context.activeVaultId, createFileFilter(request, context.chatsDirOf))) {
    const before = total;
    for (const record of file.records) {
      if (!matcher.matches(record)) {
        continue;
      }
      if (total >= offset && hits.length < limit) {
        hits.push({ ...matcher.hit(record), vaultId: file.vaultId, ...(withText ? { text: record.text } : {}) });
      }
      total++;
    }
    if (total > before) {
      files++;
    }
  }
  return { hits, total, files };
}
