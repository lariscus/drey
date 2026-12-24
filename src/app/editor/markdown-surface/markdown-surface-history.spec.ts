import { ApplicationRef, ComponentRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createComponent } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { surfaceRedo, surfaceUndo } from '@markdown-surface/read-only-reason';
import { DreyApi } from '../../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../../shared/app-config';
import { MarkdownSurface } from './markdown-surface';

/**
 * D-100 on the desktop surface: the reading view undoes what its own controls
 * committed and the buffer follows (the tab's dirty state and the save read
 * `docChanged`); an input lock and a help document refuse it.
 */
describe('MarkdownSurface undo by the read-only reason (D-100)', () => {
  const SAVED = '---\ntitle: Old title\n---\n\nBody';
  const RETITLED = '---\ntitle: New title\n---\n\nBody';

  beforeAll(() => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 16, width: 10, height: 16, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  });
  beforeEach(() => {
    window.dreyApi = { getConfig: () => Promise.resolve(normalizeAppConfig({})) } as unknown as DreyApi;
  });
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function mount(mode: 'view' | 'live'): { ref: ComponentRef<MarkdownSurface>; view: EditorView; buffer: string[] } {
    const element = document.createElement('div');
    document.body.append(element);
    const ref = createComponent(MarkdownSurface, { environmentInjector: TestBed.inject(EnvironmentInjector), hostElement: element });
    ref.setInput('mode', mode);
    TestBed.inject(ApplicationRef).attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    ref.instance.loadDocument(SAVED);
    const buffer: string[] = [];
    ref.instance.docChanged.subscribe((text) => buffer.push(text));
    const view = EditorView.findFromDOM(element.querySelector('.cm-editor') as HTMLElement)!;
    return { ref, view, buffer };
  }

  function retitle(view: EditorView): void {
    view.dispatch({ changes: { from: 0, to: SAVED.indexOf('\n---') + 4, insert: RETITLED.slice(0, RETITLED.indexOf('\n---') + 4) }, userEvent: 'input.ticket-header' });
  }

  it('the reading view undoes and redoes a title commit, and the buffer follows', () => {
    const { ref, view, buffer } = mount('view');
    retitle(view);
    expect(surfaceUndo(view)).toBe(true);
    expect(buffer.at(-1)).toBe(SAVED);
    expect(surfaceRedo(view)).toBe(true);
    expect(buffer.at(-1)).toBe(RETITLED);
    expect(view.state.readOnly).toBe(true);
    ref.destroy();
  });

  it('an input lock refuses undo while a programmatic change stands', () => {
    const { ref, view } = mount('live');
    ref.instance.setInputLock('disabled');
    ref.instance.setContent(RETITLED);
    expect(view.state.facet(EditorView.editable)).toBe(false);
    expect(surfaceUndo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(RETITLED);
    ref.instance.setInputLock(null);
    expect(surfaceUndo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe(SAVED);
    ref.destroy();
  });

  it('a help document refuses undo in the reading view', () => {
    const { ref, view } = mount('view');
    ref.instance.setInputLock('help');
    retitle(view);
    expect(surfaceUndo(view)).toBe(false);
    expect(view.state.doc.toString()).toBe(RETITLED);
    ref.destroy();
  });
});
