import { TestBed } from '@angular/core/testing';
import {
  DreyApi,
  ExitConfirmRequest,
  ExitDecision,
  NoteSaveRequest,
} from '../../../shared/ipc-api';
import { EditorService } from './editor.service';
import { ExitConfirmService } from './exit-confirm.service';
import { SessionService } from '../session';
import { UnsavedTabsService } from './unsaved-tabs.service';
import { ConfirmDialogService } from './confirm-dialog.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';

/**
 * Harness for the save-before-exit bridge (bug-5): a real `EditorService`
 * (fake `window.dreyApi`), the real `ExitConfirmService`, and the captured
 * `onExitConfirmRequest` listener so the test plays main's part.
 */
describe('ExitConfirmService', () => {
  let service: ExitConfirmService;
  let editor: EditorService;
  let exitListener: ((request: ExitConfirmRequest) => void) | undefined;
  let storeNow: (() => void) | undefined;
  let backups: string[];
  let decisions: ExitDecision[];
  let saves: NoteSaveRequest[];
  let draftSaves: Array<{ body: string; eol: string }>;

  function request(id: number): void {
    exitListener?.({ id });
  }

  beforeEach(async () => {
    localStorage.removeItem('drey.session');
    exitListener = undefined;
    storeNow = undefined;
    backups = [];
    decisions = [];
    saves = [];
    draftSaves = [];
    window.dreyApi = {
      onExitConfirmRequest: (listener: (request: ExitConfirmRequest) => void) => {
        exitListener = listener;
        return () => undefined;
      },
      onSessionStoreNow: (listener: () => void) => {
        storeNow = listener;
        return () => undefined;
      },
      resolveExitConfirm: (id: number, decision: ExitDecision) => {
        decisions.push(decision);
        return Promise.resolve();
      },
      readVaultFile: (relativePath: string) =>
        Promise.resolve({ content: `content of ${relativePath}`, modifiedMs: 100 }),
      saveNote: (req: NoteSaveRequest) => {
        saves.push(req);
        return Promise.resolve({ path: req.path, content: req.body, modifiedMs: 200 });
      },
      saveDraftNote: (req: { body: string; eol?: string }) => {
        draftSaves.push({ body: req.body, eol: req.eol ?? '\n' });
        return Promise.resolve({
          path: `.drafts/unnamed-${draftSaves.length}.md`,
          content: req.body,
          modifiedMs: 300,
        });
      },
      writeSessionBackup: (_id: string, content: string) => {
        backups.push(content);
        return Promise.resolve();
      },
      deleteSessionBackups: () => Promise.resolve(),
    } as unknown as DreyApi;
    service = TestBed.inject(ExitConfirmService);
    editor = TestBed.inject(EditorService);
    service.start();
    await TestBed.inject(SessionService).restore();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
    localStorage.removeItem('drey.session');
  });

  it('answers a clean state immediately with "discard" and shows no dialog', async () => {
    await editor.openFile('note.md');

    request(1);
    await Promise.resolve();

    expect(decisions).toEqual(['discard']);
    expect(service.pending()).toBeNull();
  });

  it('shows the dialog when documents are dirty; Cancel answers "cancel"', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');

    request(1);

    expect(service.pending()).toBe(1);
    await service.choose('cancel');
    expect(decisions).toEqual(['cancel']);
    expect(service.pending()).toBe(null);
  });

  it('Save all writes real files without on-save actions and commits scratch tabs as drafts', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');
    editor.openScratch('untitled.md', 'search export');
    TestBed.inject(VaultService).activeVaultId.set('v1');

    request(1);
    expect(service.pending()).toBe(1);

    await service.choose('save');

    expect(saves).toMatchObject([
      { path: 'note.md', body: 'an edit', eol: '\n', runOnSaveActions: false },
    ]);
    expect(draftSaves).toEqual([{ body: 'search export', eol: '\n' }]);
    // The scratch tab is re-keyed to its drafts path and clean.
    const draft = editor.docFor('v1::.drafts/unnamed-1.md');
    expect(draft?.existsOnDisk).toBe(true);
    expect(draft?.askOnSave).toBe(false);
    expect(draft?.savedContent).toBe('search export');
    expect(decisions).toEqual(['save']);
    expect(service.pending()).toBe(null);
  });

  it('a failed save keeps the app open (answers "cancel")', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');
    (window.dreyApi as Partial<DreyApi>).saveNote = () => Promise.reject(new Error('disk full'));

    request(1);
    expect(service.pending()).toBe(1);

    await service.choose('save');
    expect(decisions).toEqual(['cancel']);
    expect(service.pending()).toBe(null);
    expect(editor.isDirty()).toBe(true);
  });

  it('an untitled tab of blanks does not block and becomes no draft', async () => {
    editor.openScratch('untitled.md', ' \n ');
    request(1);
    await vi.waitFor(() => expect(decisions).toEqual(['discard']));
    expect(draftSaves).toEqual([]);
  });

  it('an untitled tab without an active vault stays in the session copy and does not block', async () => {
    const kept: string[] = [];
    (window.dreyApi as Partial<DreyApi>).writeSessionBackup = (_id, content) => (kept.push(content), Promise.resolve());
    TestBed.inject(VaultService).activeVaultId.set(null);
    editor.openScratch('untitled.md', 'typed');
    request(1);
    await vi.waitFor(() => expect(decisions).toEqual(['discard']));
    expect(draftSaves).toEqual([]);
    expect(kept).toContain('typed');
  });

  it('stays open and says so when the text could not be kept for the next start', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');
    (window.dreyApi as Partial<DreyApi>).writeSessionBackup = () => Promise.reject(new Error('disk full'));
    request(1);
    await service.choose('discard');
    expect(decisions).toEqual(['cancel']);
    expect(editor.error()).toContain('could not be kept');
  });

  it('closes at once while a switch of the workspace hangs: the text was stored before it', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    const workspaces = TestBed.inject(WorkspaceService);
    const switchWorkspace = vi.fn(() => new Promise<void>(() => undefined));
    Object.assign(workspaces, { api: { switchWorkspace } });
    void workspaces.switchTo('other');
    await vi.waitFor(() => expect(switchWorkspace).toHaveBeenCalled());
    request(1);
    expect(service.dirtyCount()).toBe(1);
    expect(decisions).toEqual(['discard']);
  });

  describe('with a tab that saves by itself', () => {
    it('writes what waits before the window closes, without a question', async () => {
      let written = false;
      TestBed.inject(UnsavedTabsService).register(async () => ((written = true), 0));
      request(1);
      await vi.waitFor(() => expect(decisions).toEqual(['discard']));
      expect(written).toBe(true);
    });

    it('asks when it could not be written; Save all tries again, leaving without saving closes', async () => {
      TestBed.inject(UnsavedTabsService).register(() => Promise.resolve(1));
      request(1);
      await vi.waitFor(() => expect(service.pending()).toBe(1));
      expect(service.dirtyCount()).toBe(1);
      await service.choose('save');
      expect(decisions).toEqual(['cancel']);
      request(2);
      await vi.waitFor(() => expect(service.pending()).toBe(2));
      await service.choose('discard');
      expect(decisions).toEqual(['cancel', 'discard']);
    });

    it('comments that could not be written ask too, as kept and not as lost', async () => {
      const beside = { any: true, waits: () => true, flush: () => Promise.resolve(false), flushAll: () => Promise.resolve({ lost: 0, kept: 2 }), drop: vi.fn(), forget: vi.fn(), retarget: vi.fn() };
      TestBed.inject(UnsavedTabsService).accompany(beside);
      request(1);
      await vi.waitFor(() => expect(service.pending()).toBe(1));
      expect([service.keptComments(), service.unwritten(), service.dirtyCount()]).toEqual([2, 0, 2]);
      await service.choose('discard');
      expect(decisions).toEqual(['discard']);
    });
  });

  it('waits for a change across notes that is being written', async () => {
    let written: () => void = () => undefined;
    TestBed.inject(UnsavedTabsService).hold(new Promise<void>((resolve) => (written = resolve)), 'Replace all');
    request(1);
    await new Promise((resolve) => setTimeout(resolve));
    expect(decisions).toEqual([]);
    written();
    await vi.waitFor(() => expect(decisions).toEqual(['discard']));
  });

  describe('with a write that takes long', () => {
    const later = (): Promise<unknown> => vi.advanceTimersByTimeAsync(12_000);
    const asked = (): string | undefined => TestBed.inject(ConfirmDialogService).current()?.message;
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('names it, stays open on Cancel, asks again at the next Quit and closes on Quit anyway', async () => {
      TestBed.inject(UnsavedTabsService).hold(new Promise(() => undefined), 'Replace all');
      request(1);
      await vi.advanceTimersByTimeAsync(5000);
      expect([asked(), decisions]).toEqual([undefined, []]);
      await later();
      expect(asked()).toContain('Replace all');
      TestBed.inject(ConfirmDialogService).cancel();
      await vi.advanceTimersByTimeAsync(0);
      expect(decisions).toEqual(['cancel']);
      request(2);
      await later();
      TestBed.inject(ConfirmDialogService).accept();
      await vi.advanceTimersByTimeAsync(0);
      expect(decisions).toEqual(['cancel', 'discard']);
    });

    it('closes by itself, and the question with it, when the write ends after all', async () => {
      let written: () => void = () => undefined;
      TestBed.inject(UnsavedTabsService).hold(new Promise<void>((resolve) => (written = resolve)), 'Replace all');
      request(1);
      await later();
      written();
      await vi.advanceTimersByTimeAsync(0);
      expect([asked(), decisions]).toEqual([undefined, ['discard']]);
    });

    it('in Save all names the note, and keeps its text before it closes', async () => {
      await editor.openFile('note.md');
      editor.updateBuffer('note.md', 'an edit');
      window.dreyApi!.saveNote = () => new Promise(() => undefined);
      request(1);
      void service.choose('save');
      await later();
      expect(asked()).toContain('note.md');
      expect(service.pending()).toBeNull();
      TestBed.inject(ConfirmDialogService).accept();
      await vi.advanceTimersByTimeAsync(0);
      expect(decisions).toEqual(['save']);
      expect(backups).toContain('an edit');
    });
  });

  it('stores at once when Windows ends the session: list and texts first, then the tabs that save by themselves', async () => {
    const flush = vi.fn(() => Promise.resolve(0));
    TestBed.inject(UnsavedTabsService).register(flush);
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'typed just now');
    storeNow?.();
    // Nothing is waited for: there may be no later.
    expect(backups).toEqual(['typed just now']);
    expect(localStorage.getItem('drey.session')).toContain('backupId');
    expect(flush).toHaveBeenCalledOnce();
    expect(service.pending()).toBeNull();
    expect(decisions).toEqual([]);
  });

  it('Exit without saving answers "discard"', async () => {
    await editor.openFile('note.md');
    editor.updateBuffer('note.md', 'an edit');

    request(1);
    expect(service.pending()).toBe(1);

    await service.choose('discard');
    expect(decisions).toEqual(['discard']);
    expect(service.pending()).toBe(null);
  });
});
