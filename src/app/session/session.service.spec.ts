import { TestBed } from '@angular/core/testing';
import type { DreyApi } from '../../../shared/ipc-api';
import { DocKindRegistry } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import { PaneService } from '../panes';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { VaultService } from '../vault';
import { SessionService } from './session.service';
import type { SessionSnapshot } from './session-snapshot';

const VAULT_ID = 'v1';
const VAULT_PATH = 'E:/vault';

describe('SessionService', () => {
  let session: SessionService;
  let editor: EditorService;
  let panes: PaneService;
  /** The band's documents, in order (req-763). */
  const bandDocs = (): (string | null)[] => panes.band().map((id) => panes.pane(id)?.active ?? null);
  const backups: Record<string, string> = { 'b-scratch': 'draft body', 'b-dirty': 'edited body' };
  /** `restore` calls the fake browser doc kind recorded, payload included. */
  let restoredKinds: Array<{ kind: string; path: string; data: unknown }>;
  /** The registered vault path -- flipped by tests to simulate a vault change. */
  let vaultPath: string;

  beforeEach(async () => {
    localStorage.clear();
    restoredKinds = [];
    vaultPath = VAULT_PATH;
    const fakeApi: Partial<DreyApi> = {
      getActiveVault: () => Promise.resolve(vaultPath),
      getActiveVaultId: () => Promise.resolve(vaultPath === VAULT_PATH ? VAULT_ID : 'v2'),
      listVaults: () =>
        Promise.resolve([
          {
            id: vaultPath === VAULT_PATH ? VAULT_ID : 'v2',
            name: 'vault',
            path: vaultPath,
            exists: true,
            active: true,
          },
        ]),
      listVaultFiles: () => Promise.resolve([]),
      readVaultFile: (p: string) => Promise.resolve({ content: `disk of ${p}`, modifiedMs: 1 }),
      readSessionBackup: (id: string) => Promise.resolve(backups[id] === undefined ? null : { content: backups[id], savedMs: 10 }),
      writeSessionBackup: () => Promise.resolve(),
      listSessionBackups: () => Promise.resolve(['b-orphan', 'b-scratch']),
      deleteSessionBackups: () => Promise.resolve(),
    };
    window.dreyApi = fakeApi as DreyApi;
    session = TestBed.inject(SessionService);
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    TestBed.inject(VaultService);
    // Let the registry load (getActiveVaultId + listVaults) settle.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // A doc-kind contribution standing in for the browser (ADR-0044): restore records the payload and re-registers the tab.
    TestBed.inject(DocKindRegistry).register({
      kind: 'browser',
      serialize: (path) => ({ url: `https://serialized/${path}` }),
      mount: () => () => undefined,
      restore: (path, data) => {
        restoredKinds.push({ kind: 'browser', path, data });
        editor.addPluginDoc('browser', path, 'New tab');
      },
    });
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  function writeSession(
    tabs: ReadonlyArray<Record<string, unknown>>,
    layout: SessionSnapshot['layout'],
    version: 1 | 2 = 2,
  ): void {
    const snap =
      version === 2
        ? { version: 2, savedAt: 1, layout, tabs }
        : // A v1 snapshot as the pre-registry app wrote it: one global vault,
          // bare relative paths in the layout.
          {
            version: 1,
            savedAt: 1,
            vault: vaultPath,
            layout: {
              ...layout,
              panes: Object.fromEntries(
                Object.entries(layout.panes).map(([id, pane]) => [
                  id,
                  {
                    ...pane,
                    tabs: pane.tabs.map((p) => p.replace(`${VAULT_ID}::`, '')),
                    active: pane.active?.replace(`${VAULT_ID}::`, '') ?? null,
                  },
                ]),
              ),
            },
            tabs: tabs.map((t) => {
              const { vaultId: _ignored, ...rest } = t as { vaultId?: unknown };
              return rest;
            }),
          };
    localStorage.setItem('drey.session', JSON.stringify(snap));
  }

  it('returns false with no stored session', async () => {
    expect(await session.restore()).toBe(false);
  });

  it('returns false when the stored v1 vault differs', async () => {
    writeSession(
      [{ vaultId: VAULT_ID, path: 'a.md', kind: 'text', onDisk: true }],
      { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: [`${VAULT_ID}::a.md`], active: `${VAULT_ID}::a.md` } }, focusedId: 'p1' },
    );
    vaultPath = 'E:/other-vault';
    await TestBed.inject(VaultService).refresh();

    expect(await session.restore()).toBe(false);
  });

  it('re-opens a disk file, a scratch buffer and a doc-kind tab into the saved layout', async () => {
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'notes/a.md', kind: 'text', onDisk: true },
        { vaultId: null, path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'b-scratch' },
        { vaultId: null, path: 'browser://2', kind: 'browser', data: { url: 'https://example.com' } },
      ],
      {
        root: {
          kind: 'split',
          id: 's1',
          direction: 'row',
          children: [
            { kind: 'leaf', paneId: 'p1' },
            { kind: 'leaf', paneId: 'p2' },
          ],
          sizes: [1, 1],
        },
        panes: {
          p1: {
            id: 'p1',
            tabs: [`${VAULT_ID}::notes/a.md`, 'untitled.md'],
            active: 'untitled.md',
          },
          p2: { id: 'p2', tabs: ['browser://2'], active: 'browser://2' },
        },
        focusedId: 'p2',
      },
    );

    const restored = await session.restore();

    expect(restored).toBe(true);
    const paths = editor.openDocs().map((d) => d.path).sort();
    expect(paths).toEqual(['browser://2', 'notes/a.md', 'untitled.md']);

    const scratch = editor.docFor('untitled.md')!;
    expect(scratch.kind).toBe('text');
    expect(scratch.bufferContent).toBe('draft body');
    expect(scratch.existsOnDisk).toBe(false);

    // The vault file is keyed into its vault's namespace.
    const diskDoc = editor.docFor(`${VAULT_ID}::notes/a.md`)!;
    expect(diskDoc.vaultId).toBe(VAULT_ID);

    // The doc-kind tab went through the registry, payload intact.
    expect(restoredKinds).toEqual([
      { kind: 'browser', path: 'browser://2', data: { url: 'https://example.com' } },
    ]);
    expect(editor.docFor('browser://2')?.kind).toBe('browser');
    // req-763: the saved split tree is read as the band -- each pane's active tab first, then its others.
    expect(bandDocs()).toEqual(['untitled.md', `${VAULT_ID}::notes/a.md`, 'browser://2']);
    expect(panes.focusedId()).toBe('p2');
    expect(panes.middlePath()).toBe('browser://2');
  });

  it('restores every disk tab side by side (no clean-focused-tab replacement)', async () => {
    // Regression guard: restore passes `keepFocused` into `openFile`, whose
    // default would otherwise close each clean tab when the next one opens.
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'notes/a.md', kind: 'text', onDisk: true },
        { vaultId: VAULT_ID, path: 'notes/b.md', kind: 'text', onDisk: true },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: {
          p1: {
            id: 'p1',
            tabs: [`${VAULT_ID}::notes/a.md`, `${VAULT_ID}::notes/b.md`],
            active: `${VAULT_ID}::notes/b.md`,
          },
        },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);
    expect(bandDocs()).toEqual([`${VAULT_ID}::notes/b.md`, `${VAULT_ID}::notes/a.md`]);
    expect(editor.openDocs().map((d) => d.path).sort()).toEqual(['notes/a.md', 'notes/b.md']);
  });

  it('restores a pinned tab as pinned and writes the pin back into the snapshot', async () => {
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'notes/a.md', kind: 'text', onDisk: true, pinned: true },
        { vaultId: VAULT_ID, path: 'notes/b.md', kind: 'text', onDisk: true },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: {
          p1: {
            id: 'p1',
            tabs: [`${VAULT_ID}::notes/a.md`, `${VAULT_ID}::notes/b.md`],
            active: `${VAULT_ID}::notes/b.md`,
          },
        },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);
    expect(editor.docFor(`${VAULT_ID}::notes/a.md`)?.pinned).toBe(true);
    expect(editor.docFor(`${VAULT_ID}::notes/b.md`)?.pinned).toBeUndefined();

    await session.flushNow();
    const stored = JSON.parse(localStorage.getItem('drey.session') ?? '{}') as SessionSnapshot;
    // The band's order: b was p1's active tab, so it comes first (req-763).
    expect(stored.tabs.map((t) => ('pinned' in t ? t.pinned : undefined))).toEqual([undefined, true]);
  });

  it('leaves an external (out-of-vault) tab out of the snapshot (ADR-0054)', async () => {
    (window.dreyApi as Partial<DreyApi>).readExternalFile = () =>
      Promise.resolve({ content: 'outside', modifiedMs: 1 });
    await editor.openFile('notes/a.md', VAULT_ID);
    await editor.openExternalFile('/tmp/outside.md');
    expect(editor.docFor('external:///tmp/outside.md')?.external).toBe(true);

    await session.restore(); // nothing stored -- just arms persistence
    await session.flushNow();
    const stored = JSON.parse(localStorage.getItem('drey.session') ?? '{}') as SessionSnapshot;

    expect(stored.tabs.map((t) => t.path)).toEqual(['notes/a.md']);
  });

  it('D-328: keeps a tab a plugin route claims (a ticket of a store checkout) and opens it again', async () => {
    const read = (): Promise<{ content: string; modifiedMs: number; title: string; routed: true }> => Promise.resolve({ content: 'ticket', modifiedMs: 1, title: 'T-0001 · Alpha', routed: true });
    (window.dreyApi as Partial<DreyApi>).readExternalFile = read;
    await editor.openExternalFile('/store/t-1/ticket.md', { viewMode: 'view' });
    await session.restore(); // nothing stored -- just arms persistence
    await session.flushNow();
    const stored = JSON.parse(localStorage.getItem('drey.session') ?? '{}') as SessionSnapshot;
    expect(stored.tabs).toEqual([{ vaultId: null, path: '/store/t-1/ticket.md', kind: 'external', viewMode: 'view', name: 'T-0001 · Alpha' }]);

    await editor.closeTab('external:///store/t-1/ticket.md', { silent: true });
    localStorage.setItem('drey.session', JSON.stringify(stored));
    expect(await session.restore()).toBe(true);
    expect(editor.docFor('external:///store/t-1/ticket.md')).toMatchObject({ external: true, routed: true, name: 'T-0001 · Alpha', viewMode: 'view' });
  });

  it('keeps the name a plugin gave a note, also when the plugin cannot say it yet at the start', async () => {
    const api = window.dreyApi as Partial<DreyApi>;
    const KEY = `${VAULT_ID}::notes/a.md`;
    api.readVaultFile = () => Promise.resolve({ content: '# Seat map', modifiedMs: 1, title: 'Seat map' });
    await editor.openFile('notes/a.md', VAULT_ID);
    await session.restore(); // nothing stored -- just arms persistence
    await session.flushNow();
    const stored = localStorage.getItem('drey.session')!;
    const startAgain = async (): Promise<string | undefined> => {
      await editor.closeTab(KEY, { silent: true });
      localStorage.setItem('drey.session', stored);
      await session.restore();
      return editor.docFor(KEY)?.name;
    };

    api.readVaultFile = () => Promise.resolve({ content: '# Seat map', modifiedMs: 1 });
    expect(await startAgain()).toBe('Seat map');
    api.readVaultFile = () => Promise.resolve({ content: '# Seats', modifiedMs: 2, title: 'Seats' });
    expect(await startAgain()).toBe('Seats');
  });

  it('brings every note back in the mode it was shown in, and leaves the mode of new notes alone', async () => {
    const [ticket, note] = ['tickets/T-0001.md', 'notes/a.md'].map((file) => `${VAULT_ID}::${file}`);
    await editor.openFile('tickets/T-0001.md', VAULT_ID, { viewMode: 'view', keepFocused: true });
    await editor.openFile('notes/a.md', VAULT_ID, { keepFocused: true });
    editor.setViewMode('source', note);
    editor.setViewMode('live', note);
    await session.restore(); // nothing stored -- just arms persistence
    await session.flushNow();
    for (const key of [ticket, note]) await editor.closeTab(key, { silent: true });
    TestBed.inject(EditorPrefsService).setDefaultMode('source');

    expect(await session.restore()).toBe(true);
    expect([ticket, note].map((key) => editor.docFor(key)?.viewMode)).toEqual(['view', 'live']);
    expect(TestBed.inject(EditorPrefsService).defaultMode()).toBe('source');
  });

  it('unsaved text of a routed tab comes back with it, or beside it when no route claims the file at this start', async () => {
    const api = window.dreyApi as Partial<DreyApi>;
    const routed = { content: 'ticket', modifiedMs: 1, routed: true as const };
    api.readExternalFile = () => Promise.resolve(routed);
    api.writeSessionBackup = async (id, text) => void (backups[id] = text);
    const KEY_OF = 'external:///store/t-1/ticket.md';
    await editor.openExternalFile('/store/t-1/ticket.md');
    await session.restore(); // nothing stored -- just arms persistence
    editor.updateBuffer(KEY_OF, 'mine');
    await session.flushNow();
    const stored = localStorage.getItem('drey.session')!;

    await editor.closeTab(KEY_OF, { silent: true });
    localStorage.setItem('drey.session', stored);
    await session.restore();
    expect(editor.docFor(KEY_OF)?.bufferContent).toBe('mine');

    await editor.closeTab(KEY_OF, { silent: true });
    localStorage.setItem('drey.session', stored);
    api.readExternalFile = () => Promise.reject(new Error('not claimed'));
    await session.restore();
    expect(editor.openDocs().map((doc) => doc.bufferContent)).toContain('mine');
  });

  it('leaves an in-app help tab out of the snapshot (ADR-0070)', async () => {
    await editor.openFile('notes/a.md', VAULT_ID);
    editor.openHelpDoc('help/manual.md', 'User manual', '# Manual', 'manual/');
    expect(editor.isHelpDoc('help/manual.md')).toBe(true);

    await session.restore(); // nothing stored -- just arms persistence
    await session.flushNow();
    const stored = JSON.parse(localStorage.getItem('drey.session') ?? '{}') as SessionSnapshot;

    expect(stored.tabs.map((t) => t.path)).toEqual(['notes/a.md']);
  });

  it('restores a v1 snapshot by mapping every tab to the active vault', async () => {
    writeSession(
      [
        { path: 'notes/a.md', kind: 'text', onDisk: true },
        { path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'b-scratch' },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: ['notes/a.md', 'untitled.md'], active: 'notes/a.md' } },
        focusedId: 'p1',
      },
      1,
    );

    expect(await session.restore()).toBe(true);
    const diskDoc = editor.docFor(`${VAULT_ID}::notes/a.md`)!;
    expect(diskDoc.vaultId).toBe(VAULT_ID);
    expect(bandDocs()).toEqual([`${VAULT_ID}::notes/a.md`, 'untitled.md']);
  });

  it('hands pre-registry snapshots (payload at the top level) to the kind as-is', async () => {
    writeSession(
      [{ vaultId: null, path: 'browser://1', kind: 'browser', url: 'https://legacy.example' } as unknown as SessionSnapshot['tabs'][number]],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: ['browser://1'], active: 'browser://1' } },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);
    expect(restoredKinds).toEqual([
      { kind: 'browser', path: 'browser://1', data: { vaultId: null, path: 'browser://1', kind: 'browser', url: 'https://legacy.example' } },
    ]);
  });

  it('drops a doc-kind tab whose kind is not registered (plugin disabled since)', async () => {
    writeSession(
      [{ vaultId: null, path: 'gone://1', kind: 'extinct-kind', data: null }],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: ['gone://1'], active: 'gone://1' } },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(false);
    expect(editor.openDocs()).toHaveLength(0);
    expect(restoredKinds).toEqual([]);
  });

  it('drops a tab whose vault is no longer registered', async () => {
    writeSession(
      [
        { vaultId: 'v-gone', path: 'notes/gone.md', kind: 'text', onDisk: true },
        { vaultId: VAULT_ID, path: 'notes/stays.md', kind: 'text', onDisk: true },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: {
          p1: {
            id: 'p1',
            tabs: [`v-gone::notes/gone.md`, `${VAULT_ID}::notes/stays.md`],
            active: `${VAULT_ID}::notes/stays.md`,
          },
        },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);
    expect(editor.openDocs().map((d) => d.path)).toEqual(['notes/stays.md']);
  });

  it('re-applies unsaved edits over a disk file via its backup', async () => {
    writeSession(
      [{ vaultId: VAULT_ID, path: 'notes/x.md', kind: 'text', onDisk: true, backupId: 'b-dirty' }],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: [`${VAULT_ID}::notes/x.md`], active: `${VAULT_ID}::notes/x.md` } },
        focusedId: 'p1',
      },
    );

    await session.restore();

    const doc = editor.docFor(`${VAULT_ID}::notes/x.md`)!;
    expect(doc.savedContent).toBe('disk of notes/x.md');
    expect(doc.bufferContent).toBe('edited body');
    expect(doc.bufferContent !== doc.savedContent).toBe(true);
  });

  it('gives unsaved edits back also when the file is no longer UTF-8, and locks the tab only without them', async () => {
    window.dreyApi.readVaultFile = () => Promise.resolve({ content: 'Gr\ufffd\ufffde', modifiedMs: 1, otherEncoding: true });
    const keys = ['x.md', 'y.md'].map((name) => `${VAULT_ID}::${name}`);
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'x.md', kind: 'text', onDisk: true, backupId: 'b-dirty' },
        { vaultId: VAULT_ID, path: 'y.md', kind: 'text', onDisk: true },
      ],
      { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: keys, active: keys[0]! } }, focusedId: 'p1' },
    );

    await session.restore();

    expect(editor.docFor(keys[0]!)?.bufferContent).toBe('edited body');
    expect(keys.map((key) => editor.takesNoText(key))).toEqual([false, true]);
  });

  it('gives unsaved edits back when the parallel read failed and the tab opened locked', async () => {
    let reads = 0;
    window.dreyApi.readVaultFile = () =>
      ++reads === 1 ? Promise.reject(new Error('held')) : Promise.resolve({ content: 'Gr\ufffd\ufffde', modifiedMs: 1, otherEncoding: true });
    const key = `${VAULT_ID}::x.md`;
    writeSession(
      [{ vaultId: VAULT_ID, path: 'x.md', kind: 'text', onDisk: true, backupId: 'b-dirty' }],
      { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: [key], active: key } }, focusedId: 'p1' },
    );

    await session.restore();

    expect(editor.docFor(key)?.bufferContent).toBe('edited body');
    expect(editor.takesNoText(key)).toBe(false);
  });

  it('skips a scratch tab whose backup is gone', async () => {
    writeSession(
      [{ vaultId: null, path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'missing' }],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: ['untitled.md'], active: 'untitled.md' } },
        focusedId: 'p1',
      },
    );
    expect(await session.restore()).toBe(false);
    expect(editor.openDocs()).toHaveLength(0);
  });

  it('D-332: a tab opened while the session came back keeps the front, beside the restored ones', async () => {
    writeSession(
      [{ vaultId: VAULT_ID, path: 'notes/a.md', kind: 'text', onDisk: true }],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: [`${VAULT_ID}::notes/a.md`], active: `${VAULT_ID}::notes/a.md` } },
        focusedId: 'p1',
      },
    );
    await editor.openFile('notes/b.md', VAULT_ID);

    expect(await session.restore()).toBe(true);

    expect(panes.allTabKeys()).toEqual(new Set([`${VAULT_ID}::notes/a.md`, `${VAULT_ID}::notes/b.md`]));
    expect(panes.focusedPane()?.active).toBe(`${VAULT_ID}::notes/b.md`);
  });

  it('an unsaved daily draft comes back under its vault key and the active doc-kind tab keeps the front', async () => {
    const draft = `${VAULT_ID}::daily/2026/12/2026-12-22.md`;
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'daily/2026/12/2026-12-22.md', kind: 'text', onDisk: false, backupId: 'b-scratch' },
        { vaultId: null, path: 'browser://2', kind: 'browser', data: { url: 'https://example.com' } },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: [draft, 'browser://2'], active: 'browser://2' } },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);

    expect(editor.openDocs().map((d) => d.key).sort()).toEqual(['browser://2', draft]);
    expect(panes.allTabKeys()).toEqual(new Set([draft, 'browser://2']));
    expect(panes.focusedPane()?.active).toBe('browser://2');
    const doc = editor.docFor(draft)!;
    expect(doc.bufferContent).toBe('draft body');
    expect(doc.existsOnDisk).toBe(false);
    expect(doc.askOnSave).toBe(false);
  });

  it('an untouched daily draft comes back clean and is written clean again, an edited one stays dirty', async () => {
    const clean = `${VAULT_ID}::daily/2026/12/2026-12-22.md`;
    const edited = `${VAULT_ID}::daily/2026/12/2026-12-21.md`;
    writeSession(
      [
        { vaultId: VAULT_ID, path: 'daily/2026/12/2026-12-22.md', kind: 'text', onDisk: false, backupId: 'b-scratch', dirty: false },
        { vaultId: VAULT_ID, path: 'daily/2026/12/2026-12-21.md', kind: 'text', onDisk: false, backupId: 'b-dirty', dirty: true },
      ],
      {
        root: { kind: 'leaf', paneId: 'p1' },
        panes: { p1: { id: 'p1', tabs: [clean, edited], active: clean } },
        focusedId: 'p1',
      },
    );

    expect(await session.restore()).toBe(true);

    // A clean draft raises no exit prompt: the second Drey of the D-334 e2e quit on it.
    expect(editor.docFor(clean)!.bufferContent).toBe(editor.docFor(clean)!.savedContent);
    expect(editor.docFor(edited)!.bufferContent).not.toBe(editor.docFor(edited)!.savedContent);
    await session.flushNow();
    const stored = JSON.parse(localStorage.getItem('drey.session') ?? '{}') as SessionSnapshot;
    expect(stored.tabs.map((t) => ('dirty' in t ? t.dirty : undefined))).toEqual([false, true]);
  });
});
