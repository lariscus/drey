/**
 * The rules of a paged section search (D-163, SDK 1.132): the page bounds,
 * the order of the hits and which hits a request leaves out. One source for
 * the tags plugin's streamed pages and the host's fallback over a provider
 * that only answers whole results.
 */
import type { SectionHit, SectionSearchPage, SectionSearchPageRequest } from './plugin-api';
import { isChatNotePath } from './structural-folders';

export const SECTION_PAGE_DEFAULT = 100;
export const SECTION_PAGE_MAX = 500;

/** The request's offset and limit, clamped: offset ≥ 0, 1 ≤ limit ≤ 500. */
export function pageBounds(request: SectionSearchPageRequest): { offset: number; limit: number } {
  const whole = (raw: unknown, fallback: number): number =>
    typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : fallback;
  return {
    offset: Math.max(0, whole(request.offset, 0)),
    limit: Math.min(SECTION_PAGE_MAX, Math.max(1, whole(request.limit, SECTION_PAGE_DEFAULT))),
  };
}

interface OrderedHit {
  readonly path: string;
  readonly vaultId?: string;
  readonly line: number;
  readonly form?: true;
}

/**
 * The order of a result: path, then vault id, then line. A note in which the words stand only in other forms comes after
 * all others, and so does such a section in its note.
 */
export function inHitOrder<T extends OrderedHit>(hits: readonly T[]): T[] {
  const noteOf = ({ vaultId, path }: OrderedHit): string => `${vaultId ?? ''} ${path}`;
  const typed = new Set(hits.filter((hit) => hit.form !== true).map(noteOf));
  const later = (yes: boolean): number => (yes ? 1 : 0);
  return [...hits].sort(
    (a, b) =>
      later(!typed.has(noteOf(a))) - later(!typed.has(noteOf(b))) ||
      a.path.localeCompare(b.path) ||
      (a.vaultId ?? '').localeCompare(b.vaultId ?? '') ||
      later(a.form === true) - later(b.form === true) ||
      a.line - b.line,
  );
}

/**
 * Whether a file takes part in the request's result: not excluded, and outside the vault's chats folder when chats are
 * left out. `chatsDirOf` names a vault's chats folder.
 */
export function createFileFilter(
  request: SectionSearchPageRequest,
  chatsDirOf: (vaultId: string) => string,
): (vaultId: string, path: string) => boolean {
  const excluded = new Set((request.exclude ?? []).map((file) => `${file.vaultId} ${file.path}`));
  const excludeChats = request.excludeChats === true;
  return (vaultId, path) =>
    !excluded.has(`${vaultId} ${path}`) &&
    !(excludeChats && isChatNotePath(path, chatsDirOf(vaultId)));
}

/**
 * Pages a whole result (the host's fallback): sorted, filtered, sliced, the
 * text kept only when asked for. Hits without a vault id pass the
 * filters under the empty id.
 */
export function pageWholeResult(
  hits: readonly SectionHit[],
  request: SectionSearchPageRequest,
  chatsDirOf: (vaultId: string) => string,
): SectionSearchPage {
  const keep = createFileFilter(request, chatsDirOf);
  const kept = inHitOrder(hits.filter((hit) => keep(hit.vaultId ?? '', hit.path)));
  const { offset, limit } = pageBounds(request);
  const files = new Set(kept.map((hit) => `${hit.vaultId ?? ''} ${hit.path}`)).size;
  const page = kept.slice(offset, offset + limit).map((hit) => {
    if (request.withText === true) {
      return { ...hit };
    }
    const { text: _text, ...rest } = hit;
    return rest;
  });
  return { hits: page, total: kept.length, files };
}

/** Shapes a page request that crossed IPC: unknown or malformed fields are dropped. */
export function parseSectionPageRequest(raw: unknown): SectionSearchPageRequest {
  const shape = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const files = Array.isArray(shape['exclude'])
    ? (shape['exclude'] as unknown[]).flatMap((item) => {
        const file = (item ?? {}) as Record<string, unknown>;
        return typeof file['vaultId'] === 'string' && typeof file['path'] === 'string'
          ? [{ vaultId: file['vaultId'], path: file['path'] }]
          : [];
      })
    : undefined;
  return {
    ...(typeof shape['offset'] === 'number' ? { offset: shape['offset'] } : {}),
    ...(typeof shape['limit'] === 'number' ? { limit: shape['limit'] } : {}),
    ...(shape['withText'] === true ? { withText: true } : {}),
    ...(shape['excludeChats'] === true ? { excludeChats: true } : {}),
    ...(files !== undefined ? { exclude: files } : {}),
  };
}
