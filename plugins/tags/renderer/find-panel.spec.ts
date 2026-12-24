// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, SectionHit } from '../../../shared/plugin-api/renderer';
import { createFindPanel } from './find-panel.js';
import { createSearchSession, type SearchSession } from './search-session.js';

const HIT: SectionHit = { path: 'a.md', line: 1, heading: 'H', snippet: 'alpha', vaultId: 'v2' };

async function mount(backend: (method: string) => Promise<unknown> = async () => ({})): Promise<{ session: SearchSession; body: HTMLElement; head: HTMLElement }> {
  document.body.innerHTML = '';
  const api = {
    backend: { invoke: backend },
    documents: { active: () => null, list: () => [] },
    appConfig: { get: async () => ({ templates: { dir: 'templates', promptsDir: 'prompts' } }) },
    search: { searchSectionsPage: async () => ({ hits: [], total: 0, files: 0 }) },
    i18n: { t: (key: string) => key },
    ui: {
      holdOverlay: () => () => undefined,
      findModes: () => [],
      onFindModesChange: () => () => undefined,
      refreshStatus: () => undefined,
      icon: () => document.createElement('i'),
      state: (options: { text: string }) => Object.assign(document.createElement('p'), { textContent: options.text }),
      createTagField: () => ({ element: document.createElement('input'), setText: () => undefined, setValues: () => undefined, focus: () => undefined, dispose: () => undefined }),
    },
    vault: {
      listVaults: async () => [{ id: 'v1', name: 'Work notes', active: true }, { id: 'v2', name: 'Home notes', active: false }],
      onChanged: () => () => undefined,
    },
  } as unknown as DreyPluginApi;
  const session = createSearchSession(api);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const panel = createFindPanel(api, session, { replaceAll: () => undefined, replaceInFile: () => undefined }, () => undefined);
  const body = document.body.appendChild(document.createElement('div'));
  const head = document.body.appendChild(document.createElement('div'));
  panel.widget.mount(body);
  panel.widget.headerActions!(head);
  return { session, body, head };
}

describe('the Find panel', () => {
  beforeEach(() => localStorage.clear());

  it('names another vault’s hits with the vault’s name', async () => {
    const { session, body } = await mount();
    Object.assign(session.state, { ran: true, hits: [HIT], total: 1, files: 1 });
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
    expect(body.textContent).toContain('tags.find.index_building');
    expect(body.textContent).not.toContain('tags.find.empty.hits');
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(body.textContent).toContain('tags.find.empty.hits');
    expect(session.state.indexing).toBe(false);
  });

  it('tells what could not be read instead of claiming there is no match', async () => {
    const { session, body } = await mount(async () => ({ building: false, unread: ['Work notes', 'Home notes/shut'] }));
    session.state.queryText = 'alpha';
    await session.run();
    expect(body.textContent).toContain('tags.find.unread');
    expect(body.textContent).not.toContain('tags.find.empty.hits');
  });

  it('says that Enter starts the search while the typed text has not been searched', async () => {
    const { session, body } = await mount();
    session.state.queryText = 'alpha';
    session.notify();
    expect(body.textContent).toContain('tags.find.empty.not_run');
    await session.run();
    expect(body.textContent).toContain('tags.find.empty.hits');
    session.state.queryText = 'alphab';
    session.notify();
    expect(body.textContent).toContain('tags.find.empty.not_run');
    expect(body.textContent).not.toContain('tags.find.empty.hits');
  });

  it('says with no match that files Git ignores were not searched', async () => {
    const { session, body } = await mount(async () => ({ building: false, ignoresSome: true }));
    session.state.queryText = 'alpha';
    await session.run();
    expect(body.textContent).toContain('tags.find.empty.hits_ignored');
  });

  it('runs the search again when a match option changes', async () => {
    const { session, head } = await mount();
    session.state.queryText = 'alpha';
    const run = vi.spyOn(session, 'run').mockResolvedValue();
    for (const label of ['tags.find.menu.match_case', 'tags.find.menu.whole_word', 'tags.find.menu.regex']) {
      head.querySelector('button')!.click();
      [...document.querySelectorAll<HTMLButtonElement>('.find-menu-item')].find((item) => item.textContent === label)!.click();
    }
    expect(run).toHaveBeenCalledTimes(3);
  });
});
