// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { registerTagsSettingsPage } from './settings.js';

vi.mock('./prefix-settings.js', () => ({
  mountPrefixCards: () => ({
    styles: () => ({ prefixes: [], roles: [] }),
    roles: document.createElement('div'),
    colors: document.createElement('div'),
    dispose: () => undefined,
  }),
}));

/** The page over a `tag-list` that answers once `built()` is called: the main half waits for the index. */
function mount(unread: string[] = [], tabs: { path: string; buffer: string }[] = [], ignored: object[] = [], failures = 0) {
  let built = (): void => undefined;
  const round = new Promise<void>((resolve) => (built = () => resolve()));
  let page: { mount(body: HTMLElement): () => void } | undefined;
  const api = {
    i18n: { t: (key: string, params?: Record<string, unknown>) => (params === undefined ? key : `${key} ${JSON.stringify(params)}`) },
    ui: {
      registerSettingsPage: (contribution: typeof page) => (page = contribution),
      showModal: (build: (box: HTMLElement) => void) => {
        build(document.body.appendChild(document.createElement('dialog')));
        return () => undefined;
      },
      settings: {
        card: () => {
          const element = document.createElement('div');
          return { element, block: (node: HTMLElement) => element.append(node) };
        },
      },
    },
    appConfig: { get: async () => ({ templates: { dir: 'templates', promptsDir: 'prompts' } }) },
    documents: { list: () => tabs.map((tab) => ({ ...tab, name: tab.path, kind: 'text', dirty: true, vaultId: 'v1', saved: '' })) },
    backend: {
      invoke: async (method: string) => {
        if (method === 'rename-preview') {
          return { ok: true, ops: [], unread: ['Two/shut'], ignored };
        }
        await round;
        if (failures-- > 0) {
          throw new Error('no answer');
        }
        const vaults = [{ id: 'v1', name: 'One' }, { id: 'v2', name: 'Two' }];
        return { vaults, tags: { v1: [{ tag: 'sailing', count: 2 }] }, unread };
      },
    },
  } as unknown as DreyPluginApi;
  registerTagsSettingsPage(api);
  const body = document.createElement('div');
  page!.mount(body);
  return { body, built };
}

describe('Settings → Tags', () => {
  it('does not say that there are no tags while the index is built', async () => {
    const { body, built } = mount();
    expect(body.textContent).toContain('tags.settings.indexing');
    expect(body.textContent).not.toContain('tags.settings.empty');
    built();
    await vi.waitFor(() => expect(body.textContent).toContain('sailing'));
    expect(body.textContent).not.toContain('tags.settings.indexing');
  });

  it('says that the tags could not be read, and reads them again on Retry', async () => {
    const { body, built } = mount([], [], [], 1);
    built();
    await vi.waitFor(() => expect(body.textContent).toContain('tags.settings.load_failed'));
    expect(body.textContent).not.toContain('tags.settings.empty');
    [...body.querySelectorAll('button')].find((button) => button.textContent === 'tags.settings.retry')!.click();
    await vi.waitFor(() => expect(body.textContent).toContain('sailing'));
  });

  it('names a vault a rename leaves out because it could not be read', async () => {
    const { body, built } = mount(['Two']);
    built();
    await vi.waitFor(() => expect(body.textContent).toContain('sailing'));
    body.querySelector<HTMLButtonElement>('button.link')!.click();
    expect(document.querySelector('dialog')!.textContent).toContain('tags.settings.rename_unread {"vaults":"Two"}');
  });

  it('names what the preview of a rename could not read', async () => {
    document.body.replaceChildren();
    const { body, built } = mount();
    built();
    await vi.waitFor(() => expect(body.textContent).toContain('sailing'));
    body.querySelector<HTMLButtonElement>('button.link')!.click();
    const dialog = document.querySelector('dialog')!;
    dialog.querySelector('input')!.value = 'boats';
    [...dialog.querySelectorAll('button')].find((button) => /preview/i.test(button.textContent ?? ''))!.click();
    await vi.waitFor(() => expect(dialog.textContent).toContain('tags.settings.rename_unread {"vaults":"Two/shut"}'));
  });

  it('leaves the open tab of a note git ignores out of a rename', async () => {
    document.body.replaceChildren();
    const tabs = [{ path: 'out/copy.md', buffer: '#sailing\n' }, { path: 'log.md', buffer: '#sailing\n' }];
    const { body, built } = mount([], tabs, [{ vaultId: 'v1', path: 'out/copy.md' }]);
    built();
    await vi.waitFor(() => expect(body.textContent).toContain('sailing'));
    body.querySelector<HTMLButtonElement>('button.link')!.click();
    const dialog = document.querySelector('dialog')!;
    dialog.querySelector('input')!.value = 'boats';
    [...dialog.querySelectorAll('button')].find((button) => /preview/i.test(button.textContent ?? ''))!.click();
    await vi.waitFor(() => expect(dialog.textContent).toContain('log.md'));
    expect(dialog.textContent).not.toContain('out/copy.md');
  });
});
