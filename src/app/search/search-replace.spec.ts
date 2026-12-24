// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, OpenTabOptions } from '../../../shared/plugin-api/renderer';
import type { ApplyResult, NoteRef } from '../../../shared/note-changes/file-changes';
import { replaceInNote, type TagSearchQuery } from '../../../shared/section-search';
import { SearchReplace } from './search-replace';
import { createSearchSession } from './search-session';

interface Tab {
  path: string;
  vaultId: string;
  buffer: string;
  dirty: boolean;
  saved?: string;
  readOnly?: boolean;
}

const settle = () => vi.waitFor(() => expect(document.querySelector('dialog')).not.toBeNull());

/** Vault `v1` is active; the backend's preview answers one closed note, `disk.md`. */
function setUp(tabs: Tab[], answer: Partial<ApplyResult> = {}, onSave: (tab: Tab) => unknown = (tab) => Object.assign(tab, { saved: tab.buffer, dirty: false }), preview: object = {}, vaults: object[] = [{ id: 'v1', name: 'One', active: true }], index: object = {}) {
  document.body.innerHTML = '';
  const calls: Array<{ method: string; payload: { exclude?: NoteRef[]; files?: NoteRef[]; scope?: unknown } }> = [];
  const saved: string[] = [];
  const find = (path: string, opts?: OpenTabOptions) => tabs.find((tab) => tab.path === path && tab.vaultId === opts?.vaultId);
  const info = (tab: Tab) => ({ saved: '', ...tab, name: tab.path, kind: 'text' });
  const api = {
    i18n: { t: (key: string, params?: Record<string, unknown>) => `${key} ${JSON.stringify(params)}` },
    ui: {
      showModal: (build: (box: HTMLElement) => void) => {
        const box = document.body.appendChild(document.createElement('dialog'));
        build(box);
        return () => box.remove();
      },
    },
    appConfig: { get: async () => ({ templates: { dir: 'patterns', promptsDir: 'prompts' } }) },
    vault: {
      listVaults: async () => vaults,
      onChanged: () => () => undefined,
    },
    search: { searchSectionsPage: async () => ({ hits: [], total: 0, files: 0 }) },
    documents: {
      active: () => null,
      onChange: () => () => undefined,
      list: () => tabs.map(info),
      get: (path: string, opts?: OpenTabOptions) => {
        const tab = find(path, opts);
        return tab === undefined ? null : info(tab);
      },
      setBuffer: (path: string, content: string, opts?: OpenTabOptions) => {
        const tab = find(path, opts)!;
        if (tab.readOnly !== true) {
          tab.buffer = content;
        }
        return tab.readOnly !== true;
      },
      save: async (path: string, opts?: OpenTabOptions) => {
        saved.push(`${opts?.vaultId}:${path}`);
        onSave(find(path, opts)!);
      },
    },
    backend: {
      invoke: async (method: string, payload: { files?: NoteRef[] }) => {
        if (method === 'ignored-notes' || method === 'search-texts') {
          return [];
        }
        if (method === 'replace-in-texts') {
          const { query, replacement, notes } = payload as unknown as { query: TagSearchQuery; replacement: string; notes: { path: string; text: string }[] };
          return notes.map((note) => replaceInNote(note.path, note.text, query, replacement));
        }
        if (method === 'index-state') {
          return index;
        }
        if (method === 'index-ready') {
          return new Promise(() => undefined);
        }
        // The run after a replace also asks whether the index is built: not a replace call.
        if (method.startsWith('replace')) {
          calls.push({ method, payload });
        }
        return method === 'replace-preview'
          ? { ok: true, ops: [{ vaultId: 'v1', path: 'disk.md', seen: 'as-shown', occurrences: 1, diff: [] }], ...preview }
          : { applied: payload.files, skipped: [], ...answer };
      },
    },
  } as unknown as DreyPluginApi;
  const session = createSearchSession(api);
  const hold = vi.fn();
  session.prefs.scope = 'vault';
  session.state.queryText = 'old';
  session.state.replacement = 'new';
  return { session, replace: new SearchReplace(api, session, hold), calls, saved, api, hold };
}

const confirmReplace = () => [...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith('search.replace_all'))!.click();
const shownFiles = () => [...document.querySelectorAll('.tag-search-modal-path')].map((node) => node.textContent);

describe('replace across notes with unsaved tabs', () => {
  beforeEach(() => localStorage.clear());

  it('covers the notes folder too where the list does (ADR-0149)', async () => {
    const { session, replace, calls } = setUp([], {}, undefined, {}, [{ id: 'v1', name: 'One', active: true }, { id: 'n', name: 'Notes', active: false, notes: true }]);
    await vi.waitFor(() => expect(session.withNotes()).toBe(true));
    await session.run();
    void replace.run();
    await settle();
    expect(calls[0]).toMatchObject({ method: 'replace-preview', payload: { scope: { kind: 'vaults', vaultIds: ['v1', 'n'] } } });
  });

  it('changes the unsaved text in its tab and leaves that note out of the backend’s files', async () => {
    const tabs: Tab[] = [
      { path: 'tab.md', vaultId: 'v1', buffer: 'old and unsaved\n', dirty: true },
      { path: 'tab.md', vaultId: 'v2', buffer: 'old in another vault\n', dirty: true },
      { path: 'patterns/x.md', vaultId: 'v1', buffer: 'old pattern\n', dirty: true },
    ];
    const { session, replace, calls, saved } = setUp(tabs);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    expect(shownFiles()).toEqual(['disk.md', 'tab.md']);
    expect(calls[0]!.payload.exclude).toEqual([{ vaultId: 'v1', path: 'tab.md' }]);
    confirmReplace();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(tabs.map((tab) => tab.buffer)).toEqual(['new and unsaved\n', 'old in another vault\n', 'old pattern\n']);
    expect(saved).toEqual(['v1:tab.md']);
    expect(calls[1]!.payload.files).toEqual([{ vaultId: 'v1', path: 'disk.md', seen: 'as-shown' }]);
  });

  it('leaves a note alone that gained unsaved text while the confirmation was open, and names it', async () => {
    const tabs: Tab[] = [{ path: 'disk.md', vaultId: 'v1', buffer: 'old\n', dirty: false }];
    const { session, replace, calls, saved } = setUp(tabs);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    tabs[0] = { ...tabs[0]!, buffer: 'old, typed since\n', dirty: true };
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).toBe('search.change.skipped {"notes":"disk.md"}'));
    expect(tabs[0]!.buffer).toBe('old, typed since\n');
    expect(saved).toEqual([]);
    expect(calls.map((call) => call.method)).toEqual(['replace-preview']);
  });

  it('with a pattern changes a tab only while its text is the one the confirmation showed', async () => {
    const tabs: Tab[] = [
      { path: 'same.md', vaultId: 'v1', buffer: 'old one\n', dirty: true },
      { path: 'typed.md', vaultId: 'v1', buffer: 'old one\n', dirty: true },
    ];
    const { session, replace } = setUp(tabs);
    session.prefs.regex = true;
    session.state.queryText = 'o(l)d';
    session.state.replacement = 'l';
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    tabs[1]!.buffer = 'typed since, old one\n';
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).toContain('typed.md'));
    expect(tabs.map((tab) => tab.buffer)).toEqual(['l one\n', 'typed since, old one\n']);
  });

  it('does nothing while the field asks for something else than the list shows', async () => {
    const { session, replace, calls } = setUp([]);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    session.state.queryText = 'older';
    await replace.run();
    expect(calls).toEqual([]);
  });

  it('covers a file that is no note neither in a tab nor on disk', async () => {
    const tabs: Tab[] = [{ path: 'site.css', vaultId: 'v1', buffer: 'old {}\n', dirty: true }];
    const { session, replace, calls } = setUp(tabs);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    expect(shownFiles()).toEqual(['disk.md']);
    expect(calls[0]!.payload.exclude).toEqual([]);
    await session.run();
    expect(session.state.hits).toEqual([]);
  });

  it('says that a note is changed but not saved when its save did not happen', async () => {
    const tabs: Tab[] = [{ path: 'tab.md', vaultId: 'v1', buffer: 'old\n', dirty: true }];
    const { session, replace } = setUp(tabs, {}, () => undefined);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).not.toBeNull());
    expect(session.state.notice).toContain('search.change.unsaved');
    expect(session.state.notice).toContain('tab.md');
    expect(session.state.notice).not.toContain('search.change.skipped');
  });

  it('says that a note is not changed when the version on disk was taken, or nothing matches any more', async () => {
    const tabs: Tab[] = [
      { path: 'disk-won.md', vaultId: 'v1', buffer: 'old\n', dirty: true },
      { path: 'retyped.md', vaultId: 'v1', buffer: 'old\n', dirty: true },
    ];
    const { session, replace, saved } = setUp(tabs, {}, (tab) => Object.assign(tab, { saved: 'old theirs\n', buffer: 'old theirs\n', dirty: false }));
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    tabs[1]!.buffer = 'something else\n';
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).not.toBeNull());
    expect(saved).toEqual(['v1:disk-won.md']);
    expect(session.state.notice).toBe('search.change.skipped {"notes":"disk-won.md, retyped.md"}');
  });

  it('names the notes the backend left alone, after the list has run again', async () => {
    const { session, replace } = setUp([], { applied: [], skipped: [{ vaultId: 'v1', path: 'disk.md' }] });
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).toContain('disk.md'));
    expect(session.state.error).toBeNull();
    await session.run();
    expect(session.state.notice).toBeNull();
  });
});

describe('what a replace waits for and names', () => {
  beforeEach(() => localStorage.clear());

  it('names in the confirmation what could not be read', async () => {
    const { session, replace } = setUp([], {}, undefined, { unreadable: [{ vaultId: 'v1', path: 'locked.md' }] }, undefined, { unread: ['One/shut'] });
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    expect(document.querySelector('dialog')!.textContent).toContain('search.unread {"places":"One/shut, One/locked.md"}');
  });

  it('prepares nothing while the index is still built', async () => {
    const { session, replace, calls } = setUp([], {}, undefined, {}, undefined, { building: true });
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    await replace.run();
    expect(calls).toEqual([]);
    expect(session.state.notice).toContain('search.index_building');
  });

  it('cannot be cancelled while it is written, and Drey waits for it', async () => {
    let write: () => void = () => undefined;
    const { session, replace, api, hold } = setUp([]);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    const invoke = api.backend.invoke;
    api.backend.invoke = async (method, payload) => (method === 'replace-apply' ? new Promise((resolve) => (write = () => resolve({ applied: [], skipped: [] }))) : invoke(method, payload));
    confirmReplace();
    const box = document.querySelector('dialog')!;
    expect([...box.querySelectorAll('button')].map((button) => button.disabled)).toEqual([true, true]);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(box.isConnected).toBe(true);
    expect(hold).toHaveBeenCalledOnce();
    write();
    await vi.waitFor(() => expect(box.isConnected).toBe(false));
  });
});

describe('a replace in the open note', () => {
  beforeEach(() => localStorage.clear());

  const inNote = async (tab: Tab) => {
    const all = setUp([tab]);
    all.api.documents.active = () => all.api.documents.get(tab.path, { vaultId: tab.vaultId }) as ReturnType<DreyPluginApi['documents']['active']>;
    all.session.prefs.scope = 'file';
    await all.session.run();
    return all;
  };

  it('searches again instead of replacing what was typed after the search', async () => {
    const tab: Tab = { path: 'a.md', vaultId: 'v1', buffer: 'old\n', dirty: false };
    const { session, replace } = await inNote(tab);
    tab.buffer = 'old, and old again\n';
    await replace.run();
    expect(tab.buffer).toBe('old, and old again\n');
    expect(session.state.notice).toContain('search.change.searched_again');
    await replace.run();
    expect(tab.buffer).toBe('new, and new again\n');
  });

  it('says why a read-only note is not changed', async () => {
    const { session, replace } = await inNote({ path: 'a.md', vaultId: 'v1', buffer: 'old\n', dirty: false, readOnly: true });
    await replace.run();
    expect(session.state.notice).toContain('search.change.read_only');
  });
});

describe('a shown match in which nothing can be replaced', () => {
  beforeEach(() => localStorage.clear());

  it('is named in the confirmation and after the replace', async () => {
    const tabs: Tab[] = [{ path: 'old.md', vaultId: 'v1', buffer: 'unsaved\n', dirty: true }];
    const { session, replace } = setUp(tabs);
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await settle();
    expect(document.querySelector('dialog')!.textContent).toContain('search.change.unreplaceable {"notes":"old.md"}');
    confirmReplace();
    await vi.waitFor(() => expect(session.state.notice).toContain('old.md'));
  });

  it('is named when there is nothing else to replace', async () => {
    const { session, replace } = setUp([], {}, undefined, { ops: [], unreplaced: [{ vaultId: 'v1', path: 'old.md' }] });
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    await session.run();
    void replace.run();
    await vi.waitFor(() => expect(session.state.notice).toContain('old.md'));
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('the confirmation of a replace across vaults', () => {
  beforeEach(() => localStorage.clear());

  it('names another vault by its name', async () => {
    const tabs: Tab[] = [{ path: 'tab.md', vaultId: 'v2', buffer: 'old\n', dirty: true }];
    const { session, replace } = setUp(tabs);
    session.prefs.scope = 'all';
    await vi.waitFor(() => expect(session.activeVaultId()).toBe('v1'));
    vi.spyOn(session, 'vaultName').mockImplementation((id) => (id === 'v2' ? 'Home notes' : id));
    await session.run();
    void replace.run();
    await settle();
    expect([...document.querySelectorAll('.tag-search-modal-vault')].map((node) => node.textContent)).toEqual(['Home notes']);
  });
});
