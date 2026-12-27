import { TestBed } from '@angular/core/testing';
import type { DreyApi, NoteSaveRequest, SessionBackup, WorkspaceState } from '../../../shared/ipc-api';
import { PaneService } from '../panes';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';
import { COMMENTS_BACKUP_ID, PLUGIN_DRAFTS_BACKUP_ID } from '../services/fixed-backup-ids';
import { SessionService } from './session.service';
import type { SessionSnapshot, SessionTab } from './session-snapshot';

/** Unsaved text outlives a restart: its backup goes only once the text was given back and then saved or discarded. */
describe('SessionService: backups of unsaved text', () => {
  const KEY = 'drey.session';
  let backups: Map<string, string>;
  let files: Map<string, string>;
  let metas: Map<string, Partial<SessionBackup>>;
  let modifiedMs: number;
  let vaultExists: boolean;
  let saves: NoteSaveRequest[];
  let session: SessionService;
  let editor: EditorService;
  let panes: PaneService;

  /** A start of the app over the same disk and the same stored session. */
  async function start(): Promise<void> {
    TestBed.resetTestingModule();
    session = TestBed.inject(SessionService);
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    await TestBed.inject(VaultService).refresh();
    await session.restore();
    await Promise.resolve();
  }

  function store(tabs: SessionTab[], shown: string[], key = KEY): void {
    const snapshot: SessionSnapshot = {
      version: 2,
      savedAt: 0,
      tabs,
      layout: { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: shown, active: shown[0] ?? null } }, focusedId: 'p1' },
    };
    localStorage.setItem(key, JSON.stringify(snapshot));
  }

  const stored = (): SessionSnapshot => JSON.parse(localStorage.getItem(KEY)!) as SessionSnapshot;
  const dirty = (path: string, backupId: string, vaultId = 'v1'): SessionTab => ({ vaultId, path, kind: 'text', onDisk: true, backupId });

  beforeEach(() => {
    localStorage.clear();
    backups = new Map([['b1', 'typed text']]);
    files = new Map();
    metas = new Map();
    modifiedMs = 5;
    vaultExists = true;
    saves = [];
    window.dreyApi = {
      getActiveVault: () => Promise.resolve('E:/vault'),
      getActiveVaultId: () => Promise.resolve('v1'),
      listVaults: () => Promise.resolve([{ id: 'v1', name: 'vault', path: 'E:/vault', exists: vaultExists, active: true }]),
      listVaultFiles: () => Promise.resolve([]),
      readVaultFile: (path: string) =>
        files.has(path) ? Promise.resolve({ content: files.get(path)!, modifiedMs }) : Promise.reject(new Error('ENOENT')),
      saveNote: (request: NoteSaveRequest) => {
        saves.push(request);
        return Promise.resolve({ path: request.path, content: request.body, modifiedMs: 9 });
      },
      readSessionBackup: (id: string) => Promise.resolve(backups.has(id) ? { content: backups.get(id)!, savedMs: 10, ...metas.get(id) } : null),
      writeSessionBackup: (id, content, meta) => (backups.set(id, content), metas.set(id, meta ?? {}), Promise.resolve()),
      listSessionBackups: () => Promise.resolve([...backups.keys()]),
      deleteSessionBackups: (ids: string[]) => (ids.forEach((id) => backups.delete(id)), Promise.resolve()),
    } as Partial<DreyApi> as DreyApi;
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  it('saves nothing any more once it is destroyed', async () => {
    files.set('a.md', 'a');
    store([{ vaultId: 'v1', path: 'a.md', kind: 'text', onDisk: true }], ['v1::a.md']);
    await start();
    vi.useFakeTimers();
    try {
      editor.updateBuffer('v1::a.md', 'typed');
      TestBed.tick();
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      TestBed.resetTestingModule();
      await vi.advanceTimersByTimeAsync(60_000);
      expect([...backups.entries()]).toEqual([['b1', 'typed text']]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the text of a file that cannot be read as an unsaved tab in its place, and says so', async () => {
    files.set('b.md', 'b');
    store([dirty('gone.md', 'b1'), { vaultId: 'v1', path: 'b.md', kind: 'text', onDisk: true }], ['v1::gone.md', 'v1::b.md']);
    await start();

    const doc = editor.docFor('v1::gone.md');
    expect(doc).toMatchObject({ path: 'gone.md', vaultId: 'v1', bufferContent: 'typed text', existsOnDisk: false, askOnSave: false });
    expect(editor.openDocs().filter((d) => d.bufferContent !== d.savedContent).map((d) => d.key)).toEqual(['v1::gone.md']);
    expect(panes.focusedPane()?.active).toBe('v1::gone.md');
    expect(editor.error()).toContain('gone.md');
    expect(backups.get('b1')).toBe('typed text');

    // The base of a file that is not there: main writes it anew, or asks when it is readable again.
    await editor.save({ key: 'v1::gone.md' });
    expect(saves).toMatchObject([{ path: 'gone.md', body: 'typed text', baseModifiedMs: 0 }]);
    await session.flushNow();
    expect(backups.has('b1')).toBe(false);
  });

  it('keeps the text of a missing vault over several starts, opens no tab, and gives it back when the vault is there', async () => {
    vaultExists = false;
    const draft: SessionTab = { vaultId: 'v1', path: 'daily.md', kind: 'text', onDisk: false, backupId: 'b2' };
    backups.set('b2', 'draft text');
    store([dirty('a.md', 'b1'), draft], ['v1::a.md', 'v1::daily.md']);
    for (let n = 0; n < 2; n++) {
      await start();
      expect(editor.openDocs()).toEqual([]);
      await session.flushNow();
      expect([...backups.keys()]).toEqual(['b1', 'b2']);
    }

    vaultExists = true;
    files.set('a.md', 'on disk');
    await start();
    expect(editor.docFor('v1::a.md')).toMatchObject({ savedContent: 'on disk', bufferContent: 'typed text' });
    expect(editor.docFor('v1::daily.md')?.bufferContent).toBe('draft text');
    expect(panes.allTabKeys()).toEqual(new Set(['v1::a.md', 'v1::daily.md']));
  });

  describe('a stored list that does not read whole', () => {
    const copies = (): string[] => Object.keys(localStorage).filter((key) => key.startsWith(`${KEY}.unread-`)).map((key) => localStorage.getItem(key)!);
    const texts = (): string[] => editor.openDocs().filter((d) => d.bufferContent !== d.savedContent).map((d) => d.bufferContent).sort();

    beforeEach(() => {
      files.set('a.md', 'on disk');
      files.set('b.md', 'b');
      backups.set('b2', 'untitled text');
      store([dirty('a.md', 'b1'), { vaultId: null, path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'b2' }, { vaultId: 'v1', path: 'b.md', kind: 'text', onDisk: true }], ['v1::a.md', 'untitled.md', 'v1::b.md']);
    });

    it.each([['the comments that wait', COMMENTS_BACKUP_ID], ['the drafts of the plugins', PLUGIN_DRAFTS_BACKUP_ID]])('never takes %s for the text of a tab', async (_what, id) => {
      backups.set(id, '[]');
      localStorage.setItem(KEY, '{');
      await start();
      expect(texts()).toEqual(['typed text', 'untitled text']);
      await session.flushNow();
      expect(backups.has(id)).toBe(true);
    });

    /** Starts over what `change` made of the list: a copy is kept, the owner told, and no text gone, also after a save. */
    async function startsOver(change: (raw: string) => string): Promise<void> {
      const raw = change(localStorage.getItem(KEY)!);
      localStorage.setItem(KEY, raw);
      await start();
      expect(copies()).toEqual([raw]);
      expect(editor.error()).toContain('list of open tabs');
      expect(texts()).toEqual(['typed text', 'untitled text']);
      await session.flushNow();
      expect([...backups.keys()].sort()).toEqual(['b1', 'b2']);
      await start();
      expect(texts()).toEqual(['typed text', 'untitled text']);
      expect(copies()).toEqual([raw]);
    }

    const without = (raw: string, key: string): string => JSON.stringify({ ...(JSON.parse(raw) as object), [key]: undefined });

    it('brings every tab back when the layout is missing', async () => {
      await startsOver((raw) => without(raw, 'layout'));
      expect(panes.allTabKeys()).toEqual(new Set(['v1::a.md', 'untitled.md', 'v1::b.md']));
    });

    it('brings back what a newer version wrote', () => startsOver((raw) => raw.replace('"version":2', '"version":3')));

    it('brings back what a cut-off list still names, and the texts it no longer does', async () => {
      await startsOver((raw) => raw.slice(0, raw.indexOf('untitled.md')));
      expect(editor.docFor('v1::a.md')?.bufferContent).toBe('typed text');
      expect(editor.docFor('recovered-1.md')?.bufferContent).toBe('untitled text');
    });

    it('leaves the texts of another workspace to its own list', async () => {
      backups.set('b3', 'of another workspace');
      store([dirty('c.md', 'b3')], ['v1::c.md'], `${KEY}:other`);
      localStorage.setItem(KEY, 'garbage');
      await start();
      expect(texts()).toEqual(['typed text', 'untitled text']);
    });

    it('deletes no text the list names, though an earlier run counted it as given back', async () => {
      localStorage.setItem('drey.session.released', JSON.stringify(['b1']));
      await startsOver((raw) => without(raw, 'layout'));
    });
  });

  it('keeps the text of a vault that is not registered', async () => {
    store([dirty('a.md', 'b1', 'v-gone')], ['v-gone::a.md']);
    await start();
    await session.flushNow();
    expect(editor.openDocs()).toEqual([]);
    expect(backups.has('b1')).toBe(true);
    expect(stored().tabs).toEqual([dirty('a.md', 'b1', 'v-gone')]);
  });

  it('keeps an untitled tab whose backup cannot be read right now for the next start', async () => {
    store([{ vaultId: null, path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'b1' }], ['untitled.md']);
    const read = window.dreyApi!.readSessionBackup;
    window.dreyApi!.readSessionBackup = () => Promise.resolve(null);
    await start();
    await session.flushNow();
    expect(editor.openDocs()).toEqual([]);
    window.dreyApi!.readSessionBackup = read;
    await start();
    expect(editor.docFor('untitled.md')?.bufferContent).toBe('typed text');
  });

  it('gives a second text of the same file back in an untitled tab instead of dropping one', async () => {
    files.set('a.md', 'on disk');
    backups.set('b2', 'older text');
    store([dirty('a.md', 'b1'), dirty('a.md', 'b2')], ['v1::a.md']);
    await start();
    expect(editor.openDocs().map((d) => [d.key, d.bufferContent])).toEqual([['v1::a.md', 'typed text'], ['a.md', 'older text']]);
    await session.flushNow();
    expect([...backups.values()]).toEqual(['typed text', 'older text']);
  });

  it('leaves the backups of another workspace\'s session alone', async () => {
    backups.set('b-lab', 'text of the lab');
    store([dirty('lab.md', 'b-lab', 'v2')], ['v2::lab.md'], `${KEY}:lab`);
    files.set('a.md', 'on disk');
    store([dirty('a.md', 'b1')], ['v1::a.md']);
    await start();
    await session.flushNow();
    expect(backups.get('b-lab')).toBe('text of the lab');
  });

  it('deletes a discarded tab\'s backup, at the next start when it was not deleted at once', async () => {
    files.set('a.md', 'on disk');
    store([dirty('a.md', 'b1')], ['v1::a.md']);
    await start();
    const remove = window.dreyApi!.deleteSessionBackups;
    window.dreyApi!.deleteSessionBackups = () => Promise.reject(new Error('held'));
    await editor.closeTab('v1::a.md', { silent: true });
    await session.flushNow();
    expect(backups.has('b1')).toBe(true);
    window.dreyApi!.deleteSessionBackups = remove;
    await start();
    expect(backups.has('b1')).toBe(false);
  });

  describe('a file that changed while Drey was closed', () => {
    const base = { modifiedMs: 5, content: 'as it was' };

    /** What the save of the restored tab finds: main compares the time it sends with the file's. */
    async function standing(): Promise<number | undefined> {
      await start();
      expect(editor.docFor('v1::a.md')).toMatchObject({ bufferContent: 'typed text', diskChanged: true });
      await editor.save({ key: 'v1::a.md' });
      return saves[0]?.baseModifiedMs;
    }

    beforeEach(() => {
      files.set('a.md', 'changed elsewhere');
      modifiedMs = 20;
      store([dirty('a.md', 'b1')], ['v1::a.md']);
    });

    it('is a conflict: the tab stands on the state its text was typed over', async () => {
      metas.set('b1', { base });
      expect(await standing()).toBe(5);
    });

    it('asks also when the file has its old time back', async () => {
      metas.set('b1', { base: { ...base, modifiedMs: 20 } });
      expect(await standing()).toBe(0);
    });

    it('asks for a copy of an older Drey when the file is newer than it', async () => {
      expect(await standing()).toBe(0);
    });

    it('is no question when it only has another time, or already holds the text', async () => {
      metas.set('b1', { base: { ...base, content: 'changed elsewhere' } });
      await start();
      expect(editor.docFor('v1::a.md')).toMatchObject({ bufferContent: 'typed text', savedContent: 'changed elsewhere', modifiedMs: 20 });
      expect(editor.docFor('v1::a.md')?.diskChanged).not.toBe(true);
      files.set('a.md', 'typed text');
      metas.set('b1', { base });
      await start();
      expect(editor.docFor('v1::a.md')).toMatchObject({ bufferContent: 'typed text', savedContent: 'typed text' });
    });
  });

  describe('files outside the vaults', () => {
    const FILE = 'E:\\out\\a.md';
    const KEY_OUT = 'external://E:/out/a.md';

    beforeEach(() => {
      files.set(FILE, 'on disk');
      window.dreyApi!.readExternalFile = (path) =>
        files.has(path) ? Promise.resolve({ content: files.get(path)!, modifiedMs }) : Promise.reject(new Error('gone'));
    });

    it('give their unsaved text back after a restart, in place', async () => {
      await start();
      await editor.openExternalFile(FILE);
      editor.updateBuffer(KEY_OUT, 'typed outside');
      expect(await session.flushNow()).toBe(true);
      expect([...metas.values()]).toEqual([{ base: { modifiedMs: 5, content: 'on disk' }, external: FILE }]);
      await start();
      expect(editor.docFor(KEY_OUT)).toMatchObject({ bufferContent: 'typed outside', savedContent: 'on disk', external: true });
      expect(panes.allTabKeys()).toEqual(new Set([KEY_OUT]));
    });

    it('open with their text when the file cannot be read, and say so', async () => {
      metas.set('b1', { base: { modifiedMs: 5, content: 'on disk' }, external: FILE });
      files.delete(FILE);
      store([{ vaultId: null, path: FILE, kind: 'external', backupId: 'b1' }], [KEY_OUT]);
      await start();
      expect(editor.docFor(KEY_OUT)).toMatchObject({ bufferContent: 'typed text', savedContent: 'on disk', external: true });
      expect(editor.error()).toContain('a.md');
    });

    it('that open read only now stay as they are, and the text opens beside', async () => {
      metas.set('b1', { base: { modifiedMs: 5, content: 'as it was' }, external: FILE });
      window.dreyApi!.readExternalFile = () => Promise.resolve({ content: 'on disk', modifiedMs: 20, routed: true, readOnly: true });
      store([{ vaultId: null, path: FILE, kind: 'external', backupId: 'b1' }], [KEY_OUT]);
      await start();
      expect(editor.docFor(KEY_OUT)).toMatchObject({ bufferContent: 'on disk', savedContent: 'on disk', modifiedMs: 20 });
      expect(editor.docFor('a.md')).toMatchObject({ bufferContent: 'typed text', askOnSave: true });
    });

    it('without unsaved text stay closed, as before', async () => {
      await start();
      await editor.openExternalFile(FILE);
      await session.flushNow();
      expect(stored().tabs).toEqual([]);
    });
  });

  it('writes the copy a few seconds after the first change, also while typing goes on', async () => {
    files.set('a.md', 'on disk');
    await start();
    await editor.openFile('a.md', 'v1');
    vi.useFakeTimers();
    try {
      for (let n = 0; n < 40; n++) {
        editor.updateBuffer('v1::a.md', `typing ${n}`);
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(100);
      }
    } finally {
      vi.useRealTimers();
    }
    expect([...backups.values()].some((text) => text.startsWith('typing '))).toBe(true);
    expect(stored().tabs).toMatchObject([{ path: 'a.md', backupId: expect.any(String) }]);
  });

  it('takes no typing once the session of a workspace that is left was stored, and keeps it under its own key', async () => {
    await start();
    editor.openScratch('untitled.md', 'typed');
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    const content = document.body.appendChild(document.createElement('div'));
    content.setAttribute('data-typing-area', '');
    const workspaces = TestBed.inject(WorkspaceService);
    const state = { enabled: true, workspaces: [], activeId: null, newWorkspacesIn: '' } as unknown as WorkspaceState;
    let during: unknown;
    Object.assign(workspaces, {
      api: {
        switchWorkspace: () => {
          workspaces.state.set({ ...state, activeId: 'other' });
          window.dispatchEvent(new Event('beforeunload'));
          during = [content.hasAttribute('inert'), document.body.hasAttribute('inert'), localStorage.getItem(`${KEY}:other`), [...backups.values()].includes('typed')];
          return Promise.reject(new Error('no switch'));
        },
      },
    });
    await expect(workspaces.switchTo('other')).rejects.toThrow('no switch');
    expect(during).toEqual([true, false, null, true]);
    expect(stored().tabs).toHaveLength(1);
    expect(content.hasAttribute('inert')).toBe(false);
    content.remove();

    // Main had already changed the open workspace: the tabs still in the window never go over the other one's.
    localStorage.setItem(`${KEY}:other`, 'the session of the other');
    editor.openScratch('second.md', 'typed later');
    await session.flushNow();
    expect(localStorage.getItem(`${KEY}:other`)).toBe('the session of the other');
    expect(stored().tabs).toHaveLength(2);
  });

  it('says when a copy could not be written', async () => {
    await start();
    editor.openScratch('untitled.md', 'typed');
    window.dreyApi!.writeSessionBackup = () => Promise.reject(new Error('disk full'));
    expect(await session.flushNow()).toBe(false);
  });

  it('a window that closes before its session came back keeps the stored one', async () => {
    store([dirty('a.md', 'b1')], ['v1::a.md']);
    const before = localStorage.getItem(KEY);
    TestBed.resetTestingModule();
    const listen = vi.spyOn(window, 'addEventListener');
    TestBed.inject(SessionService);
    const closing = listen.mock.calls.find(([type]) => type === 'beforeunload')![1] as () => void;
    listen.mockRestore();
    closing();
    expect(localStorage.getItem(KEY)).toBe(before);
  });
});
