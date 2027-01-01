import { TestBed } from '@angular/core/testing';
import { DreyApi, ExternalSaveRequest, ExternalSaveResult, NoteSaveRequest, NoteSaveResult } from '../../../shared/ipc-api';
import { ConflictService } from '../conflict';
import { DocDiskSyncService, externalPathKey } from './doc-disk-sync.service';
import { EditorService } from './editor.service';

/**
 * The save-conflict flow (milestone 60, ADR-0060): what `EditorService`
 * does when main refuses a save because the file changed on disk, and how
 * a dirty tab is marked when the watcher round reports its file.
 */
describe('EditorService save conflicts', () => {
  const KEY = 'v1::a.md';
  let service: EditorService;
  let conflicts: ConflictService;
  let disk: { content: string; modifiedMs: number };
  let saves: NoteSaveRequest[];
  let captured: Array<{ path: string; content: string; origin: string }>;

  beforeEach(() => {
    disk = { content: 'original', modifiedMs: 100 };
    saves = [];
    captured = [];
    const api: Partial<DreyApi> = {
      readVaultFile: () => Promise.resolve({ ...disk }),
      // The fake main: refuses a stale base unless forced, like NoteManager.
      saveNote: (request: NoteSaveRequest): Promise<NoteSaveResult> => {
        saves.push(request);
        if (request.baseModifiedMs !== undefined && request.force !== true && request.baseModifiedMs !== disk.modifiedMs) {
          return Promise.resolve({
            path: request.path,
            content: request.body,
            modifiedMs: request.baseModifiedMs,
            conflict: { ...disk },
          });
        }
        disk = { content: request.body, modifiedMs: disk.modifiedMs + 1 };
        return Promise.resolve({ path: request.path, content: request.body, modifiedMs: disk.modifiedMs });
      },
      captureNoteHistory: (path: string, content: string, origin: string) => {
        captured.push({ path, content, origin });
        return Promise.resolve(true);
      },
    };
    window.dreyApi = api as DreyApi;
    service = TestBed.inject(EditorService);
    conflicts = TestBed.inject(ConflictService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  async function openAndEdit(): Promise<void> {
    await service.openFile('a.md', 'v1');
    service.updateBuffer(KEY, 'my edit');
  }

  /** Answers the merge dialog: one side as it is, a merged text, or cancel. */
  async function answerWhenAsked(choice: 'mine' | 'disk' | 'cancel' | { merged: string }): Promise<void> {
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    const pending = conflicts.pending()!;
    conflicts.answer(
      choice === 'cancel'
        ? null
        : choice === 'mine'
          ? pending.mine
          : choice === 'disk'
            ? pending.disk
            : choice.merged,
    );
  }

  it('saves straight through when the file is as the tab last read it', async () => {
    await openAndEdit();
    await service.save({ key: KEY });
    expect(saves).toHaveLength(1);
    expect(saves[0].baseModifiedMs).toBe(100);
    expect(service.docFor(KEY)?.modifiedMs).toBe(101);
  });

  it('a touched but unchanged file is no conflict: writes over that very state, no dialog', async () => {
    await openAndEdit();
    disk = { content: 'original', modifiedMs: 900 };
    await service.save({ key: KEY });
    expect(conflicts.pending()).toBeNull();
    expect(saves.map((s) => [s.baseModifiedMs, s.force])).toEqual([[100, undefined], [900, undefined]]);
    expect(saves[1].origin).toBeUndefined();
    expect(disk.content).toBe('my edit');
  });

  it('"Keep mine" overwrites and tells the history it was a conflict', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await answerWhenAsked('mine');
    await done;
    expect(saves[1]).toMatchObject({ baseModifiedMs: 900, origin: 'conflict', body: 'my edit' });
    expect(disk.content).toBe('my edit');
    expect(service.docFor(KEY)?.bufferContent).toBe(service.docFor(KEY)?.savedContent);
  });

  it('a merged result becomes the buffer and the file; the buffer as it was is recorded', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    expect(conflicts.pending()).toMatchObject({ base: 'original', disk: 'theirs', mine: 'my edit' });
    await answerWhenAsked({ merged: 'theirs\nmy edit' });
    await done;
    expect(saves[1]).toMatchObject({ baseModifiedMs: 900, origin: 'conflict', body: 'theirs\nmy edit' });
    expect(captured).toEqual([{ path: 'a.md', content: 'my edit', origin: 'conflict' }]);
    const doc = service.docFor(KEY);
    expect(doc?.bufferContent).toBe('theirs\nmy edit');
    expect(doc?.savedContent).toBe('theirs\nmy edit');
  });

  it('a further change while the question stands asks again, over the version shown before', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    disk = { content: 'theirs, twice', modifiedMs: 950 };
    conflicts.answer('theirs\nmy edit');
    await vi.waitFor(() => expect(conflicts.pending()?.disk).toBe('theirs, twice'));
    expect(disk.content).toBe('theirs, twice');
    expect(conflicts.pending()).toMatchObject({ base: 'theirs', mine: 'theirs\nmy edit' });
    conflicts.answer('all three');
    await done;
    expect(disk.content).toBe('all three');
    expect(service.isDirty()).toBe(false);
  });

  it('text that came into the tab while the question stood is not replaced by the answer', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    service.updateBuffer(KEY, 'my edit, and more');
    conflicts.answer('theirs\nmy edit');
    await done;
    expect(service.docFor(KEY)).toMatchObject({ bufferContent: 'my edit, and more', diskChanged: true });
    expect(disk.content).toBe('theirs');
  });

  it('"Use disk version" records the buffer and loads the file', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await answerWhenAsked('disk');
    await done;
    expect(saves).toHaveLength(1);
    expect(captured).toEqual([{ path: 'a.md', content: 'my edit', origin: 'conflict' }]);
    const doc = service.docFor(KEY);
    expect(doc?.bufferContent).toBe('theirs');
    expect(doc?.savedContent).toBe('theirs');
    expect(doc?.modifiedMs).toBe(900);
  });

  it('"Cancel" writes nothing and keeps the tab dirty', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await answerWhenAsked('cancel');
    await done;
    expect(saves).toHaveLength(1);
    expect(disk.content).toBe('theirs');
    expect(service.docFor(KEY)?.bufferContent).toBe('my edit');
    expect(service.isSaving()).toBe(false);
  });

  describe('watcher round', () => {
    it('marks a dirty tab instead of touching it', async () => {
      await openAndEdit();
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      const doc = service.docFor(KEY);
      expect(doc?.diskChanged).toBe(true);
      expect(doc?.bufferContent).toBe('my edit');
    });

    it('takes the name a plugin gives the changed file', async () => {
      await service.openFile('a.md', 'v1');
      window.dreyApi!.readVaultFile = () => Promise.resolve({ content: '# Seats', modifiedMs: 900, title: 'Seats' });
      await service.reloadFromVaultChange('v1', ['a.md']);
      expect(service.docFor(KEY)).toMatchObject({ name: 'Seats', bufferContent: '# Seats' });
    });

    /** The next read of the file ends only after `during` has run. */
    function whileReading(during: () => void | Promise<void>): void {
      const read = window.dreyApi!.readVaultFile;
      window.dreyApi!.readVaultFile = async (path, vaultId) => {
        window.dreyApi!.readVaultFile = read;
        const answer = await read(path, vaultId);
        await during();
        return answer;
      };
    }

    it('keeps text typed while the changed file is read, and marks the tab', async () => {
      await service.openFile('a.md', 'v1');
      disk = { content: 'theirs', modifiedMs: 900 };
      whileReading(() => service.updateBuffer(KEY, 'original, typed'));
      await service.reloadFromVaultChange('v1', ['a.md']);
      const doc = service.docFor(KEY);
      expect(doc?.bufferContent).toBe('original, typed');
      expect(doc?.savedContent).toBe('original');
      expect(doc?.modifiedMs).toBe(100);
      expect(doc?.diskChanged).toBe(true);
    });

    it('does not bring back an older text when the tab was saved while the file was read', async () => {
      await service.openFile('a.md', 'v1');
      whileReading(async () => {
        service.updateBuffer(KEY, 'saved meanwhile');
        await service.save({ key: KEY });
      });
      await service.reloadFromVaultChange('v1', ['a.md']);
      expect(service.docFor(KEY)?.bufferContent).toBe('saved meanwhile');
      expect(service.docFor(KEY)?.savedContent).toBe('saved meanwhile');
    });

    it('keeps typed text when the file is gone by the time it is read', async () => {
      await service.openFile('a.md', 'v1');
      whileReading(() => {
        service.updateBuffer(KEY, 'typed');
        throw new Error('gone');
      });
      await service.reloadFromVaultChange('v1', ['a.md']);
      expect(service.docFor(KEY)).toMatchObject({ bufferContent: 'typed', existsOnDisk: true });
    });

    it('drops the dialog’s answer when the tab’s text changed while it was open', async () => {
      for (const answer of ['disk', 'mine', { merged: 'both' }] as const) {
        await openAndEdit();
        disk = { content: 'theirs', modifiedMs: 900 };
        await service.reloadFromVaultChange('v1', ['a.md']);
        const done = service.resolveDiskChange(KEY);
        await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
        service.updateBuffer(KEY, 'my edit, and more');
        await answerWhenAsked(answer);
        await done;
        expect(service.docFor(KEY)).toMatchObject({ bufferContent: 'my edit, and more', diskChanged: true });
      }
    });

    it('"Use disk version" keeps text that arrives while the file is read again', async () => {
      await openAndEdit();
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      const done = service.resolveDiskChange(KEY);
      await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
      whileReading(() => service.updateBuffer(KEY, 'my edit, and more'));
      await answerWhenAsked('disk');
      await done;
      expect(service.docFor(KEY)).toMatchObject({ bufferContent: 'my edit, and more', diskChanged: true });
    });

    it('records the previous text when a clean tab reloads', async () => {
      await service.openFile('a.md', 'v1');
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      expect(captured).toEqual([{ path: 'a.md', content: 'original', origin: 'external' }]);
      expect(service.docFor(KEY)?.bufferContent).toBe('theirs');
    });

    it('"Keep mine" on the mark records the disk version and clears it; the next save goes through', async () => {
      await openAndEdit();
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      const done = service.resolveDiskChange(KEY);
      await answerWhenAsked('mine');
      await done;
      expect(captured).toEqual([{ path: 'a.md', content: 'theirs', origin: 'conflict' }]);
      expect(service.docFor(KEY)?.diskChanged).toBe(false);
      await service.save({ key: KEY });
      expect(saves).toHaveLength(1);
      expect(disk.content).toBe('my edit');
    });

    it('a merged result on the mark replaces the buffer and records both versions', async () => {
      await openAndEdit();
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      const done = service.resolveDiskChange(KEY);
      await answerWhenAsked({ merged: 'both' });
      await done;
      expect(captured.map((c) => c.content)).toEqual(['theirs', 'my edit']);
      const doc = service.docFor(KEY);
      expect(doc?.bufferContent).toBe('both');
      expect(doc?.savedContent).toBe('theirs');
      await service.save({ key: KEY });
      expect(saves).toHaveLength(1);
      expect(disk.content).toBe('both');
    });

    it('"Use disk version" on the mark reloads the tab', async () => {
      await openAndEdit();
      disk = { content: 'theirs', modifiedMs: 900 };
      await service.reloadFromVaultChange('v1', ['a.md']);
      const done = service.resolveDiskChange(KEY);
      await answerWhenAsked('disk');
      await done;
      const doc = service.docFor(KEY);
      expect(doc?.bufferContent).toBe('theirs');
      expect(doc?.diskChanged).toBe(false);
    });
  });
});

/**
 * req-725: a tab outside every vault (an OS-opened file, a plain-folder file, a
 * ticket of a dricket checkout that is no vault) is guarded the same way: main
 * answers a changed file with `conflict`, the merge dialog decides.
 */
describe('EditorService save conflicts outside the vaults (req-725)', () => {
  const FILE = 'E:/outside/a.md';
  const KEY = 'external://E:/outside/a.md';
  let service: EditorService;
  let conflicts: ConflictService;
  let disk: { content: string; modifiedMs: number };
  let saves: ExternalSaveRequest[];
  let captured: unknown[];

  beforeEach(() => {
    TestBed.resetTestingModule();
    disk = { content: 'original', modifiedMs: 100 };
    saves = [];
    captured = [];
    const api: Partial<DreyApi> = {
      readExternalFile: () => Promise.resolve({ ...disk }),
      saveExternalFile: (request: ExternalSaveRequest): Promise<ExternalSaveResult> => {
        saves.push(request);
        if (request.baseModifiedMs !== undefined && request.force !== true && request.baseModifiedMs !== disk.modifiedMs) {
          return Promise.resolve({ content: request.body, modifiedMs: request.baseModifiedMs, conflict: { ...disk } });
        }
        disk = { content: request.body, modifiedMs: disk.modifiedMs + 1 };
        return Promise.resolve({ content: request.body, modifiedMs: disk.modifiedMs });
      },
      captureNoteHistory: (...args) => (captured.push(args), Promise.resolve(true)),
    };
    window.dreyApi = api as DreyApi;
    service = TestBed.inject(EditorService);
    conflicts = TestBed.inject(ConflictService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  async function openAndEdit(): Promise<void> {
    await service.openExternalFile(FILE);
    service.updateBuffer(KEY, 'my edit');
  }

  it('sends the base it read and saves straight through when nothing changed', async () => {
    await openAndEdit();
    await service.save({ key: KEY });
    expect(saves).toEqual([{ path: FILE, body: 'my edit', eol: '\n', baseModifiedMs: 100 }]);
    expect(service.docFor(KEY)?.modifiedMs).toBe(101);
    expect(service.isDirty()).toBe(false);
  });

  it('asks on a changed file, writes the merged text over the version shown, and keeps the own text as a version', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    expect(conflicts.pending()?.disk).toBe('theirs');
    conflicts.answer('merged');
    await done;
    expect(saves[1]).toEqual({ path: FILE, body: 'merged', eol: '\n', baseModifiedMs: 900, origin: 'conflict' });
    expect(captured).toEqual([[FILE, 'my edit', 'conflict', 'outside-vaults']]);
    expect(service.docFor(KEY)?.savedContent).toBe('merged');
    expect(service.isDirty()).toBe(false);
  });

  it('keeps the tab dirty and writes nothing when the dialog is cancelled', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    conflicts.answer(null);
    await done;
    expect(saves).toHaveLength(1);
    expect(service.isDirty()).toBe(true);
  });

  it('a route that compares no time gets the settled text with force, after the same version came back', async () => {
    await openAndEdit();
    window.dreyApi!.saveExternalFile = (request) => {
      saves.push(request);
      return Promise.resolve({ content: request.body, modifiedMs: 5, ...(request.force === true ? {} : { conflict: { content: 'theirs', modifiedMs: 900 } }) });
    };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    conflicts.answer('merged');
    await done;
    expect(saves.map((s) => s.force === true)).toEqual([false, false, true]);
    expect(service.isDirty()).toBe(false);
  });

  it('takes the disk version without writing when that is the answer, and keeps the own text as a version', async () => {
    await openAndEdit();
    disk = { content: 'theirs', modifiedMs: 900 };
    const done = service.save({ key: KEY });
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    conflicts.answer('theirs');
    await done;
    expect(saves).toHaveLength(1);
    expect(service.docFor(KEY)?.bufferContent).toBe('theirs');
    expect(service.docFor(KEY)?.modifiedMs).toBe(900);
    expect(service.isDirty()).toBe(false);
    expect(captured).toEqual([[FILE, 'my edit', 'conflict', 'outside-vaults']]);
  });

  describe('a reported change outside the vaults (D-308)', () => {
    it('a clean external tab follows its file, matched without case and slash direction', async () => {
      await service.openExternalFile(FILE);
      disk = { content: 'engine rewrote it', modifiedMs: 900 };
      await TestBed.inject(DocDiskSyncService).reloadFromExternalChange(['e:\\OUTSIDE\\a.md']);
      expect(service.docFor(KEY)?.bufferContent).toBe('engine rewrote it');
      expect(service.docFor(KEY)?.modifiedMs).toBe(900);
      expect(service.isDirty()).toBe(false);
    });

    it('a dirty external tab keeps its text and is marked; the mark settles against the file outside', async () => {
      await openAndEdit();
      disk = { content: 'engine rewrote it', modifiedMs: 900 };
      const sync = TestBed.inject(DocDiskSyncService);
      await sync.reloadFromExternalChange([FILE]);
      expect(service.docFor(KEY)?.diskChanged).toBe(true);
      expect(service.docFor(KEY)?.bufferContent).toBe('my edit');
      const done = service.resolveDiskChange(KEY);
      await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
      expect(conflicts.pending()?.disk).toBe('engine rewrote it');
      conflicts.answer('engine rewrote it');
      await done;
      expect(service.docFor(KEY)?.bufferContent).toBe('engine rewrote it');
      expect(service.docFor(KEY)?.diskChanged).toBe(false);
    });

    it('another file outside the vaults leaves the tab alone', async () => {
      await service.openExternalFile(FILE);
      disk = { content: 'engine rewrote it', modifiedMs: 900 };
      await TestBed.inject(DocDiskSyncService).reloadFromExternalChange(['E:/outside/b.md']);
      expect(service.docFor(KEY)?.bufferContent).toBe('original');
    });

    it('compares a Windows path without case, any other path exactly', () => {
      expect(externalPathKey('C:\\Store\\T-1.md')).toBe('c:/store/t-1.md');
      expect(externalPathKey('/home/me/T-1.md')).toBe('/home/me/T-1.md');
    });
  });

  it('repeats the save without a question when only the timestamp moved', async () => {
    await openAndEdit();
    disk = { content: 'original', modifiedMs: 900 };
    await service.save({ key: KEY });
    expect(conflicts.pending()).toBeNull();
    expect(saves.map((s) => [s.baseModifiedMs, s.force])).toEqual([[100, undefined], [900, undefined]]);
  });
});
