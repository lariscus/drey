// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, FindChange, FindHeaderOptions, FindQuery, SectionHit } from '../../../shared/plugin-api/renderer';
import { FindPanel } from './find-panel';
import type { SearchReplace } from './search-replace';
import { createSearchSession, HINT_AFTER_MS, LIVE_AFTER_MS, type SearchSession } from './search-session';

const HIT: SectionHit = { path: 'a.md', line: 1, heading: 'H', snippet: 'alpha', vaultId: 'v2' };

async function mount(backend: (method: string) => Promise<unknown> = async () => ({})): Promise<{ session: SearchSession; body: HTMLElement; type: (text: string) => void }> {
  document.body.innerHTML = '';
  let change: (query: FindQuery, cause: FindChange) => void = () => undefined;
  const api = {
    backend: { invoke: backend },
    documents: { active: () => null, list: () => [], onChange: () => () => undefined },
    appConfig: { get: async () => ({ templates: { dir: 'templates', promptsDir: 'prompts' } }) },
    search: { searchSectionsPage: async () => ({ hits: [], total: 0, files: 0 }) },
    i18n: { t: (key: string) => key },
    ui: {
      refreshStatus: () => undefined,
      icon: () => document.createElement('i'),
      state: (options: { text: string }) => Object.assign(document.createElement('p'), { textContent: options.text }),
      createFindHeader: (options: FindHeaderOptions) => {
        change = options.onChange;
        return { element: document.createElement('div'), actions: document.body.appendChild(document.createElement('div')), show: () => undefined, focus: () => undefined, attachList: () => undefined, announce: () => undefined, dispose: () => undefined };
      },
    },
    vault: {
      listVaults: async () => [{ id: 'v1', name: 'Work notes', active: true }, { id: 'v2', name: 'Home notes', active: false }],
      onChanged: () => () => undefined,
    },
  } as unknown as DreyPluginApi;
  const session = createSearchSession(api);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const panel = new FindPanel(api, session, { run: async () => undefined } as unknown as SearchReplace);
  const body = document.body.appendChild(document.createElement('div'));
  panel.widget.mount(body);
  return { session, body, type: (text) => change({ tags: [], text, scope: session.prefs.scope }, 'text') };
}

describe('the Search panel', () => {
  beforeEach(() => localStorage.clear());

  it('names another vault’s hits with the vault’s name', async () => {
    const { session, body } = await mount();
    Object.assign(session.state, { ran: true, hits: [HIT], total: 1, files: 1, revision: 1 });
    session.notify();
    expect(body.querySelector('.find-group-vault')?.textContent).toBe('Home notes');
  });

  it('says the index is being built instead of no matches, and searches again once it is', async () => {
    let building = true;
    let finish: () => void = () => undefined;
    const round = new Promise<void>((resolve) => (finish = resolve));
    const { session, body } = await mount(async (method) => {
      if (method === 'index-ready') {
        await round;
        building = false;
      }
      return { building };
    });
    session.state.queryText = 'alpha';
    await session.run();
    expect(body.textContent).toContain('search.index_building');
    expect(body.textContent).not.toContain('search.empty.hits');
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(body.textContent).toContain('search.empty.hits');
    expect(session.state.indexing).toBe(false);
  });

  it('tells what could not be read instead of claiming there is no match', async () => {
    const { session, body } = await mount(async () => ({ building: false, unread: ['Work notes', 'Home notes/shut'] }));
    session.state.queryText = 'alpha';
    await session.run();
    expect(body.textContent).toContain('search.unread');
    expect(body.textContent).not.toContain('search.empty.hits');
  });

  it('says that Enter starts the search for a single letter, and keeps the list of before', async () => {
    const { session, body, type } = await mount();
    vi.useFakeTimers();
    type('a');
    expect(body.textContent).not.toContain('search.empty.not_run');
    await vi.advanceTimersByTimeAsync(HINT_AFTER_MS);
    vi.useRealTimers();
    expect(body.textContent).toContain('search.empty.not_run');
    Object.assign(session.state, { ran: true, hits: [HIT], total: 1, files: 1, revision: 9 });
    type('b');
    expect(body.querySelectorAll('.find-hit')).toHaveLength(1);
    expect(body.textContent).not.toContain('search.empty.not_run');
  });

  it('searches once the typing rests, and keeps the list while a pattern is unfinished', async () => {
    const { session, body, type } = await mount();
    vi.useFakeTimers();
    const run = vi.spyOn(session.texts, 'hits');
    type('al');
    type('alp');
    await vi.advanceTimersByTimeAsync(LIVE_AFTER_MS);
    vi.useRealTimers();
    expect(run).toHaveBeenCalledTimes(1);
    session.prefs.regex = true;
    type('alp(');
    expect(body.querySelector('.find-foot')!.textContent).toContain('alp(');
    expect(body.querySelector('.find-list')!.textContent).toBe('search.empty.hits');
  });

  it('still says that a pattern is unfinished when an earlier search ends after it was typed', async () => {
    const { session, body, type } = await mount();
    session.prefs.regex = true;
    session.state.queryText = 'alp';
    const earlier = session.run();
    type('alp(');
    await earlier;
    expect(body.querySelector('.find-foot')!.textContent).toContain('alp(');
  });

  it('shows with Replace open what goes and what comes, and marks what Replace leaves alone', async () => {
    const { session, body } = await mount();
    const hit: SectionHit = { ...HIT, snippet: 'alpha in #alpha', marks: [{ from: 0, to: 5 }, { from: 9, to: 15, kind: 'tag' }] };
    Object.assign(session.state, { ran: true, hits: [hit], total: 1, files: 1, revision: 1, replacement: 'beta' });
    session.prefs.replaceOpen = true;
    session.notify();
    const text = (selector: string) => [...body.querySelectorAll(selector)].map((node) => node.textContent);
    expect([text('.find-del'), text('.find-ins'), text('.find-hit .find-mark')]).toEqual([['alpha'], ['beta'], ['#alpha']]);
  });

  it('says with no match that files Git ignores were not searched', async () => {
    const { session, body } = await mount(async () => ({ building: false, ignoresSome: true }));
    session.state.queryText = 'alpha';
    await session.run();
    expect(body.textContent).toContain('search.empty.hits_ignored');
  });

  it('runs the search again when a match option changes', async () => {
    const { session } = await mount();
    session.state.queryText = 'alpha';
    const run = vi.spyOn(session, 'run').mockResolvedValue();
    for (const label of ['search.menu.match_case', 'search.menu.whole_word', 'search.menu.regex']) {
      document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    }
    expect(run).toHaveBeenCalledTimes(3);
  });
});
