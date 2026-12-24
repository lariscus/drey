/**
 * D-163: the rules of a paged section search — the bounds, the order, the
 * filters, the host's fallback over a whole result, and the request shaped
 * after IPC.
 */
import { describe, expect, it } from 'vitest';
import type { TagSearchHit } from './plugin-api';
import {
  pageBounds,
  pageWholeResult,
  parseSectionPageRequest,
  SECTION_PAGE_DEFAULT,
  SECTION_PAGE_MAX,
} from './section-search-page';

function hit(vaultId: string, path: string, line: number): TagSearchHit {
  return { vaultId, path, line, heading: 'H', snippet: 's', text: `${path}:${line}` };
}

describe('pageBounds', () => {
  it('defaults to the first page of 100 and caps a page at 500', () => {
    expect(pageBounds({})).toEqual({ offset: 0, limit: SECTION_PAGE_DEFAULT });
    expect(pageBounds({ offset: -4, limit: 0 })).toEqual({ offset: 0, limit: 1 });
    expect(pageBounds({ offset: 7.9, limit: 10_000 })).toEqual({ offset: 7, limit: SECTION_PAGE_MAX });
    expect(pageBounds({ offset: Number.NaN, limit: Number.POSITIVE_INFINITY })).toEqual({ offset: 0, limit: SECTION_PAGE_DEFAULT });
  });
});

describe('pageWholeResult', () => {
  const whole = [hit('v2', 'a.md', 1), hit('v1', 'b.md', 2), hit('v1', 'chats/x.md', 1), hit('v1', 'a.md', 5), hit('v1', 'a.md', 1)];

  it('orders by path, vault, line and slices the page, without text', () => {
    const page = pageWholeResult(whole, { offset: 1, limit: 2 }, () => 'chats');
    expect(page.hits.map((h) => `${h.vaultId} ${h.path}:${h.line}`)).toEqual(['v1 a.md:5', 'v2 a.md:1']);
    expect(page.hits[0]).not.toHaveProperty('text');
    expect(page).toMatchObject({ total: 5, files: 4 });
  });

  it('keeps the text when asked, and filters before it counts', () => {
    const page = pageWholeResult(
      whole,
      { withText: true, excludeChats: true, exclude: [{ vaultId: 'v1', path: 'b.md' }, { vaultId: 'v2', path: 'a.md' }] },
      () => 'chats',
    );
    expect(page.hits.map((h) => h.text)).toEqual(['a.md:1', 'a.md:5']);
    expect(page).toMatchObject({ total: 2, files: 1 });
  });
});

describe('parseSectionPageRequest', () => {
  it('keeps the well-formed fields and drops the rest', () => {
    expect(
      parseSectionPageRequest({
        offset: 100,
        limit: 'many',
        withText: 'yes',
        excludeChats: true,
        exclude: [{ vaultId: 'v1', path: 'a.md' }, { path: 'b.md' }, null],
      }),
    ).toEqual({ offset: 100, excludeChats: true, exclude: [{ vaultId: 'v1', path: 'a.md' }] });
    expect(parseSectionPageRequest(undefined)).toEqual({});
  });
});
