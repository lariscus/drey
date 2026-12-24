/**
 * D-163: the section index's paged answers — pages equal to the whole
 * result, the cap, the text only on request, the word matches in one pass,
 * a section's text on demand.
 */
import { sweepOver } from '../../shared/swept-note-index.spec-support';
import { describe, expect, it } from 'vitest';
import type { SectionSearchScope } from '../../shared/plugin-api';
import { compareSectionHits, SECTION_PAGE_MAX } from '../../shared/section-search-page';
import type { TagSearchQuery } from '../../shared/section-search';
import { runTagSearch, type TagSearchHit } from '../../shared/section-search';
import { SectionIndex } from './section-index';
import { SectionSearch } from './section-search';

const NOTES: Record<string, Record<string, string>> = {
  v1: {
    'b.md': '# Beta\n\nalpha one #work\n\n## Empty alpha\n\n## Two\n\nalpha two\n',
    'a.md': '# Alpha note\n\nnothing here\n\n## More\n\nALPHA again #work/x\n',
    'chats/c.md': '# Chat\n\nalpha in a chat\n',
  },
  v2: {
    'a.md': '# Other vault\n\nalpha from v2\n',
    'z.md': '# Zed\n\nbeta only\n',
  },
};

async function buildIndex(): Promise<SectionIndex> {
  const index = new SectionIndex(sweepOver(async (vaultId) => Object.keys(NOTES[vaultId] ?? {}), async (vaultId, path) => NOTES[vaultId][path]));
  await Promise.all(['v1', 'v2'].map((id) => index.requestRebuild(id)));
  return index;
}

/** A dense vault for paging: `files` notes of `sections` sections, every one holding the word. */
async function denseIndex(files: number, sections: number): Promise<SectionIndex> {
  const notes = new Map<string, string>();
  for (let f = 0; f < files; f++) {
    const body = Array.from({ length: sections }, (_, s) => `## Part ${s}\n\nword ${f}-${s}\n`).join('\n');
    notes.set(`n-${String(f).padStart(3, '0')}.md`, `# Note ${f}\n\nword lead\n\n${body}`);
  }
  const index = new SectionIndex(sweepOver(async () => [...notes.keys()], async (_vaultId, path) => notes.get(path) ?? ''));
  await index.requestRebuild('v1');
  return index;
}

const CONTEXT = { activeVaultId: 'v1', chatsDirOf: () => 'chats' };

const searchSectionPage = (index: SectionIndex, ...page: Parameters<SectionSearch['page']>) => new SectionSearch(index, null).page(...page);

/** The whole result, ordered path, vault, line, without text. */
function wholeResult(index: SectionIndex, query: TagSearchQuery, scope: SectionSearchScope | undefined): object[] {
  return index
    .filesInScope(scope, 'v1')
    .flatMap(({ vaultId, files }) => runTagSearch([...files.values()].flat(), query).map((hit): TagSearchHit => ({ ...hit, vaultId })))
    .sort(compareSectionHits)
    .map(({ text: _text, ...hit }) => hit);
}

describe('searchSectionPage', () => {
  it('answers the first page equal to the whole result, with the size of the whole', async () => {
    const index = await buildIndex();
    const query = { tags: [], text: 'alpha' };
    const page = await searchSectionPage(index, query, { kind: 'all' }, { limit: 3 }, CONTEXT);
    const whole = wholeResult(index, query, { kind: 'all' });
    expect(page.hits).toEqual(whole.slice(0, 3));
    expect(page.total).toBe(whole.length);
    expect(page.files).toBe(4);
  });

  it('answers, page after page, exactly the whole result', async () => {
    const index = await denseIndex(40, 9);
    for (const query of [
      { tags: [], text: 'word' },
      { tags: [], text: 'Part', match: { caseSensitive: true } },
      { tags: [], text: 'word 3', match: { wholeWord: true } },
      { tags: [], text: 'part [1-3]$', match: { regex: true } },
    ] satisfies TagSearchQuery[]) {
      const whole = wholeResult(index, query, undefined);
      const pages: object[] = [];
      for (let offset = 0; ; offset += 37) {
        const page = await searchSectionPage(index, query, undefined, { offset, limit: 37 }, CONTEXT);
        expect(page.total).toBe(whole.length);
        if (page.hits.length === 0) {
          break;
        }
        pages.push(...page.hits);
      }
      expect(pages).toEqual(whole);
    }
  });

  it('caps a page: 100 by default, at most 500 whatever is asked', async () => {
    const index = await denseIndex(60, 10);
    const query = { tags: [], text: 'word' };
    expect((await searchSectionPage(index, query, undefined, {}, CONTEXT)).hits).toHaveLength(100);
    const big = await searchSectionPage(index, query, undefined, { limit: 100_000 }, CONTEXT);
    expect(big.hits).toHaveLength(SECTION_PAGE_MAX);
    expect(big.total).toBe(60 * 11);
  });

  it('sends the text only when the page asks for it', async () => {
    const index = await buildIndex();
    const query = { tags: [], text: 'alpha' };
    const plain = await searchSectionPage(index, query, { kind: 'vault', vaultId: 'v2' }, {}, CONTEXT);
    expect(plain.hits[0]).not.toHaveProperty('text');
    expect(plain.hits[0].snippet).toBe('alpha from v2');
    const full = await searchSectionPage(index, query, { kind: 'vault', vaultId: 'v2' }, { withText: true }, CONTEXT);
    expect(full.hits[0].text).toBe('alpha from v2');
  });

  it('leaves out chats and excluded files before counting', async () => {
    const index = await buildIndex();
    const query = { tags: [], text: 'alpha' };
    const page = await searchSectionPage(
      index,
      query,
      { kind: 'vault', vaultId: 'v1' },
      { excludeChats: true, exclude: [{ vaultId: 'v1', path: 'b.md' }] },
      CONTEXT,
    );
    expect(page.hits.map((hit) => `${hit.vaultId} ${hit.path}:${hit.line}`)).toEqual(['v1 a.md:1', 'v1 a.md:5']);
    expect(page).toMatchObject({ total: 2, files: 1 });
  });

  it('keeps the tag rules of the search (a parent tag finds its nested tags)', async () => {
    const index = await buildIndex();
    const query = { tags: ['work'], text: '' };
    expect((await searchSectionPage(index, query, undefined, {}, CONTEXT)).hits).toEqual(wholeResult(index, query, undefined));
    expect((await searchSectionPage(index, query, undefined, {}, CONTEXT)).total).toBe(2);
  });

  it('answers nothing for an empty query or a broken pattern', async () => {
    const index = await buildIndex();
    expect(await searchSectionPage(index, { tags: [], text: '  ' }, undefined, {}, CONTEXT)).toEqual({ hits: [], total: 0, files: 0 });
    expect((await searchSectionPage(index, { tags: [], text: 'a(', match: { regex: true } }, undefined, {}, CONTEXT)).total).toBe(0);
  });
});
