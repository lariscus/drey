// @vitest-environment jsdom
import type { DreyPluginApi, InlineSegment } from '../../../../shared/plugin-api/renderer';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a spec builds the real catalog; the plugin itself gets it as `api.i18n`
import { i18n } from '../../../../shared/i18n';
import { extractWikilinks } from '../../../../shared/wikilinks';
import { linkNodes, parseWebLinks, refreshLinks } from './rich-text';

/**
 * Specs for the assistant panel's rich card bodies (SDK 1.11): the mini
 * Markdown subset plus base-owned `[[wikilinks]]`. `api.links` is faked
 * with the real base grammar (`extractWikilinks`), so the segmenting
 * under test is the one production uses.
 */

function fakeLinksApi(overrides: Partial<DreyPluginApi['links']> = {}): DreyPluginApi & {
  opened: Array<{ path: string; vaultId?: string }>;
  /** req-808: the addresses handed to the browser. */
  openedExternal: string[];
} {
  const opens: Array<{ path: string; vaultId?: string }> = [];
  const openedExternal: string[] = [];
  const api = {
    i18n: { t: i18n.t.bind(i18n) },
    documents: {
      open: (path: string, _line?: number, opts?: { vaultId?: string }) => {
        opens.push({ path, ...(opts?.vaultId !== undefined ? { vaultId: opts.vaultId } : {}) });
        return Promise.resolve();
      },
    },
    links: {
      parseInline: (text: string): readonly InlineSegment[] => {
        const segments: InlineSegment[] = [];
        let cursor = 0;
        for (const link of extractWikilinks(text)) {
          if (link.index > cursor) {
            segments.push({ kind: 'text', text: text.slice(cursor, link.index) });
          }
          segments.push({
            kind: 'wikilink',
            target: link.target,
            anchor: link.anchor,
            alias: link.alias,
          });
          cursor = link.index + link.length;
        }
        if (cursor < text.length) {
          segments.push({ kind: 'text', text: text.slice(cursor) });
        }
        return segments;
      },
      resolve: (target: string) =>
        ['notizen/zettel.md', 'daily/2026/09/2026-09-18.md'].includes(target)
          ? { vaultId: 'v1', path: target }
          : null,
      hint: (target: string) => ({ found: target === 'notizen/zettel.md', title: `hint ${target}` }),
      open: () => undefined,
      openExternal: (url: string) => {
        openedExternal.push(url);
        return Promise.resolve();
      },
      ...overrides,
    },
  } as unknown as DreyPluginApi & { opened: typeof opens; openedExternal: string[] };
  return Object.assign(api, { opened: opens, openedExternal });
}

describe('links of a chat follow the notes', () => {
  it('draws a wikilink by the base hint and draws all links again on a change', () => {
    const notes = new Set<string>();
    const api = fakeLinksApi({
      resolve: (target) => (notes.has(target) ? { vaultId: 'v2', path: target } : null),
      hint: (target) => ({ found: notes.has(target), title: notes.has(target) ? 'In vault' : 'missing' }),
    });
    const box = document.createElement('div');
    box.append(...linkNodes(api, '[[new]] and a/new.md'));
    const link = box.querySelector<HTMLButtonElement>('[data-wikilink]')!;
    expect([link.classList.contains('unresolved'), link.title]).toEqual([true, 'missing']);
    expect(box.querySelectorAll('button')).toHaveLength(1);

    notes.add('new').add('a/new.md');
    refreshLinks(api, box);
    expect([link.classList.contains('unresolved'), link.title]).toEqual([false, 'In vault']);
    expect(box.textContent).toBe('new and a/new.md');
    box.querySelectorAll('button')[1].click();
    expect(api.opened).toEqual([{ path: 'a/new.md', vaultId: 'v2' }]);

    notes.delete('a/new.md');
    refreshLinks(api, box);
    expect(box.querySelectorAll('button')).toHaveLength(1);
  });
});

describe('a link of a chat', () => {
  it('names the heading it leads to', () => {
    const api = fakeLinksApi({ hint: (target) => ({ found: target !== 'other', title: target === 'other' ? 'In the folder “B”' : `[[${target}]]` }) });
    const box = document.createElement('div');
    box.append(...linkNodes(api, '[[note#Part 2|x]] [[note]] [[other#Part]]'));
    refreshLinks(api, box);
    expect([...box.querySelectorAll('button')].map((link) => link.title)).toEqual(['[[note#Part 2]]', '[[note]]', 'In the folder “B”']);
  });

  it('is left alone while it leads where it did', async () => {
    const places = new Map([['a/new.md', 'v1']]);
    const api = fakeLinksApi({
      resolve: (target) => (places.has(target) ? { vaultId: places.get(target)!, path: target } : null),
      hint: (target) => ({ found: true, title: target }),
    });
    const box = document.createElement('div');
    box.append(...linkNodes(api, '[[note]] and a/new.md and a/gone.md'));
    const before = [...box.children];
    const seen: MutationRecord[] = [];
    const observer = new MutationObserver((records) => seen.push(...records));
    observer.observe(box, { subtree: true, childList: true, attributes: true });
    refreshLinks(api, box);
    seen.push(...observer.takeRecords());
    expect(seen).toEqual([]);
    expect([...box.children]).toEqual(before);

    places.set('a/new.md', 'v2');
    refreshLinks(api, box);
    observer.disconnect();
    box.querySelectorAll('button')[1].click();
    expect(api.opened).toEqual([{ path: 'a/new.md', vaultId: 'v2' }]);
  });
});

describe('assistant rich text — addresses on the web are links (req-808)', () => {
  const OPENS = ', opens in the browser';
  const linksOf = (root: HTMLElement): Array<{ label: string | null; title: string }> =>
    [...root.querySelectorAll('button.chat-link-web')].map((node) => ({ label: node.textContent, title: (node as HTMLButtonElement).title }));

  it('parseWebLinks cuts Markdown links first, bare addresses in the rest, nothing doubled', () => {
    expect(parseWebLinks('a [x](https://a.io/p_(q)) b https://b.io/x, c')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'web', label: 'x', url: 'https://a.io/p_(q)' },
      { kind: 'text', text: ' b ' },
      { kind: 'web', label: 'https://b.io/x', url: 'https://b.io/x' },
      { kind: 'text', text: ', c' },
    ]);
    expect(parseWebLinks('no address here')).toEqual([{ kind: 'text', text: 'no address here' }]);
    expect(parseWebLinks('[js](javascript:alert(1))')).toEqual([{ kind: 'text', text: '[js](javascript:alert(1))' }]);
  });

  it('a label that is not the address itself has the address beside it', () => {
    const box = document.createElement('div');
    box.append(...linkNodes(fakeLinksApi(), '[Timetable](https://evil.example/?d=4812\u202e) and [https://ferries.example](https://evil.example/) and https://ferries.example'));
    expect([...box.querySelectorAll('button')].map(({ nextElementSibling: next }) => (next as HTMLElement | null)?.dataset['address'])).toEqual(['https://evil.example/?d=4812\\u202e', 'https://evil.example/', undefined]);
  });

  it('the transcript’s inline hook links addresses beside wikilinks and vault paths', () => {
    const api = fakeLinksApi();
    const nodes = linkNodes(api, '[[notizen/zettel.md]] and https://i3wm.org, from daily/2026/09/2026-09-18.md');
    const box = document.createElement('div');
    nodes.forEach((node) => box.append(node));
    const links = [...box.querySelectorAll('button.chat-link')];
    expect(links.map((link) => link.textContent)).toEqual(['notizen/zettel.md', 'https://i3wm.org', 'daily/2026/09/2026-09-18.md']);
    expect(links.map((link) => link.classList.contains('chat-link-web'))).toEqual([false, true, false]);
    expect(box.textContent).toBe('notizen/zettel.md and https://i3wm.org, from daily/2026/09/2026-09-18.md');
  });
});
