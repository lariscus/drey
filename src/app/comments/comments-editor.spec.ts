// @vitest-environment jsdom
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { I18nService } from '../i18n';
import { KeybindingService, type Command } from '../keybindings';
import { EditorContextMenuRegistry } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import { EditTargetService } from '../services/edit-target.service';
import { LogService } from '../services/log.service';
import { registerCommentsEditor } from './comments-editor';
import { CommentsService } from './comments.service';
import { SuggestionsService } from './suggestions.service';

/**
 * D-179: *Comment* starts the draft at the selection, so its field is there to type into — in the lane (req-831,
 * board G) or in the text under the passage (req-832, board H); no panel opens, there is none.
 */
describe('registerCommentsEditor — Comment starts the draft at the passage (D-179, req-832)', () => {
  const KEY = 'v1::concepts/csv.md';
  const TEXT = '# CSV\n\nQuotes only where needed.\n';
  const doc = { key: KEY, vaultId: 'v1', path: 'concepts/csv.md', kind: 'text', existsOnDisk: true, bufferContent: TEXT, savedContent: TEXT };

  let commands: Command[];
  let comments: CommentsService;
  let view: EditorView;
  let host: HTMLElement;

  beforeEach(() => {
    commands = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: signal([doc]), docFor: (k: string) => (k === KEY ? doc : null) } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: SuggestionsService, useValue: {} },
        { provide: I18nService, useValue: { t: (k: string) => k } },
        { provide: KeybindingService, useValue: { register: (c: Command) => commands.push(c) } },
      ],
    });
    comments = TestBed.inject(CommentsService);
    runInInjectionContext(TestBed.inject(Injector), () => registerCommentsEditor());
    host = document.createElement('div');
    document.body.appendChild(host);
    const from = TEXT.indexOf('Quotes');
    view = new EditorView({ state: EditorState.create({ doc: TEXT, selection: { anchor: from, head: from + 6 } }), parent: host });
    comments.attach(view, () => KEY);
    TestBed.inject(EditTargetService).register(view);
    // A document that can take comments is loaded without a sidecar.
    (window as unknown as { dreyApi: unknown }).dreyApi = { readReviewSidecar: async () => null };
  });

  afterEach(() => {
    view.destroy();
    host.remove();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('the shortcut starts the draft on the selection', async () => {
    await comments.load(KEY);
    commands.find((c) => c.id === 'comments.add')!.run();
    expect(comments.draft()).toMatchObject({ key: KEY, text: 'Quotes' });
  });

  it('the context menu row starts it too', async () => {
    await comments.load(KEY);
    const item = TestBed.inject(EditorContextMenuRegistry)
      .items({ surface: 'editor', docPath: doc.path, target: view.contentDOM, lineNumber: 3, lineText: '' })
      .find((i) => i.commandId === 'comments.add')!;
    item.run?.();
    expect(comments.draft()).toMatchObject({ key: KEY, text: 'Quotes' });
  });

  it('opens nothing when there is no selection to comment on', async () => {
    await comments.load(KEY);
    view.dispatch({ selection: { anchor: 0 } });
    commands.find((c) => c.id === 'comments.add')!.run();
    expect(comments.draft()).toBeNull();
  });

  it('dropping the draft gives the focus back to the editor at the selection', async () => {
    await comments.load(KEY);
    commands.find((c) => c.id === 'comments.add')!.run();
    view.dispatch({ selection: { anchor: 0 } });
    comments.dropDraft();
    expect(comments.draft()).toBeNull();
    const from = TEXT.indexOf('Quotes');
    expect(view.state.selection.main).toMatchObject({ from, to: from + 6 });
    expect(view.hasFocus).toBe(true);
  });
});
