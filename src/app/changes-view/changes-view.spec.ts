// @vitest-environment jsdom
import { runInInjectionContext, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { placesBetween } from '../../../shared/change-blocks';
import { EditorExtensionRegistry } from '../plugin-host';
import { registerChangesView } from './changes-editor';
import { ChangesViewService } from './changes-view.service';

/** The changes of a note reach the surfaces that show it, and no other. */
const BEFORE = 'Eins ist da.\n';
const NOW = 'Eins ist hier.\n';

describe('ChangesViewService', () => {
  const views: EditorView[] = [];
  let changes: ChangesViewService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    runInInjectionContext(TestBed.inject(Injector), () => registerChangesView());
    changes = TestBed.inject(ChangesViewService);
  });

  afterEach(() => {
    views.splice(0).forEach((view) => view.destroy());
    vi.useRealTimers();
  });

  function surface(path: string, doc = NOW): EditorView {
    const context = { slot: 'document' as const, path: () => path, filename: () => path, vaultId: () => 'v' };
    const view = new EditorView({ doc, extensions: TestBed.inject(EditorExtensionRegistry).extensionsFor('document', context) as Extension[] });
    views.push(view);
    vi.runAllTimers();
    return view;
  }

  const show = (mode: 'result' | 'changes' = 'changes', undo: (id: string) => void = () => undefined): void =>
    changes.show('v::a.md', { now: NOW, places: placesBetween(BEFORE, NOW), mode, undo });
  const words = (view: EditorView): number => view.contentDOM.querySelectorAll('del').length;

  it('draws into every surface of the note, also one that opens later, and takes it away again', () => {
    const first = surface('a.md');
    const other = surface('b.md');
    show();
    const late = surface('a.md');
    expect([first, other, late].map(words)).toEqual([1, 0, 1]);
    show('result');
    expect([first, late].map(words)).toEqual([0, 0]);
    show();
    changes.show('v::a.md', null);
    expect([first, late].map(words)).toEqual([0, 0]);
    expect([first, late].map((view) => view.contentDOM.querySelector('[data-change]'))).toEqual([null, null]);
  });

  it('draws nothing where the text is another one than was compared', () => {
    const view = surface('a.md', 'Ganz anders.\n');
    show();
    expect(words(view)).toBe(0);
  });

  it('hands the button of a place to whoever shows the changes', () => {
    const undone: string[] = [];
    show('changes', (id) => undone.push(id));
    changes.config(() => 'v::a.md').onUndo('p1');
    changes.config(() => 'v::b.md').onUndo('p2');
    expect(undone).toEqual(['p1']);
  });
});
