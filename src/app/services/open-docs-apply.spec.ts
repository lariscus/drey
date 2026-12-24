import { TestBed } from '@angular/core/testing';
import type { DreyApi, NoteSaveRequest, NoteSaveResult, OpenDocsReply } from '../../../shared/ipc-api';
import { CommentsService } from '../comments';
import { ConflictService } from '../conflict';
import { EditorService } from './editor.service';
import { OpenDocsBridgeService } from './open-docs-bridge.service';

/** A change main makes in an open tab, over the real editor and its save. */
describe('a change of an open tab asked for by the main process', () => {
  const KEY = 'v1::a.md';
  const OTHER = 'v1::b.md';
  const BEFORE = '- [ ] order\nkept\n';
  const AFTER = '- [x] order\nkept\n';
  let editor: EditorService;
  let bridge: OpenDocsBridgeService;
  let disk: Record<string, { content: string; modifiedMs: number }>;

  beforeEach(async () => {
    disk = { 'a.md': { content: BEFORE, modifiedMs: 100 }, 'b.md': { content: 'other\n', modifiedMs: 100 } };
    window.dreyApi = {
      readVaultFile: (path: string) => Promise.resolve({ ...disk[path] }),
      saveNote: (request: NoteSaveRequest): Promise<NoteSaveResult> => {
        const file = disk[request.path];
        if (request.baseModifiedMs !== file.modifiedMs) {
          return Promise.resolve({ path: request.path, content: request.body, modifiedMs: 0, conflict: { ...file } });
        }
        disk[request.path] = { content: request.body, modifiedMs: file.modifiedMs + 1 };
        return Promise.resolve({ path: request.path, ...disk[request.path] });
      },
      captureNoteHistory: () => Promise.resolve(true),
    } as Partial<DreyApi> as DreyApi;
    TestBed.configureTestingModule({ providers: [{ provide: CommentsService, useValue: { loadedFor: () => undefined } }] });
    editor = TestBed.inject(EditorService);
    bridge = TestBed.inject(OpenDocsBridgeService);
    await editor.openFile('a.md', 'v1');
    await editor.openFile('b.md', 'v1', { keepFocused: true });
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  const apply = (over: { save?: boolean; reveal?: boolean } = {}): Promise<OpenDocsReply> =>
    bridge.handle({ id: 1, kind: 'apply', vaultId: 'v1', path: 'a.md', before: BEFORE, after: AFTER, save: true, origin: 'tasks', reveal: false, ...over });

  it.each([true, false])('is refused by a tab that got other text since it was read (save: %s)', async (save) => {
    editor.updateBuffer(KEY, `${BEFORE}typed`);
    expect(await apply({ save })).toEqual({ outcome: 'refused' });
    expect(editor.docFor(KEY)?.bufferContent).toBe(`${BEFORE}typed`);
    expect(disk['a.md'].content).toBe(BEFORE);
  });

  it('leaves the caret in the note the user writes in, unless it is told to show the tab', async () => {
    expect(await apply()).toEqual({ outcome: 'saved' });
    expect(disk['a.md'].content).toBe(AFTER);
    expect(editor.activePath()).toBe(OTHER);

    expect(await bridge.handle({ id: 2, kind: 'apply', vaultId: 'v1', path: 'a.md', before: AFTER, after: BEFORE, save: true, origin: 'mcp', reveal: true })).toEqual({ outcome: 'saved' });
    expect(editor.activePath()).toBe(KEY);
  });

  it.each([
    ['disk', 'undone'],
    ['cancel', 'unsaved'],
    ['mine', 'saved'],
  ] as const)('looks at the saved text after a conflict: %s is %s', async (choice, outcome) => {
    disk['a.md'] = { content: `${BEFORE}theirs\n`, modifiedMs: 200 };
    const conflicts = TestBed.inject(ConflictService);
    const answer = apply();
    await vi.waitFor(() => expect(conflicts.pending()).not.toBeNull());
    const { mine, disk: theirs } = conflicts.pending()!;
    conflicts.answer(choice === 'disk' ? theirs : choice === 'mine' ? mine : null);
    expect(await answer).toEqual({ outcome });
  });
});
