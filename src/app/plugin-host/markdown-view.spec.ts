import { ApplicationRef, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { DreyApi } from '../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../shared/app-config';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { MarkdownSurface } from '../editor/markdown-surface/markdown-surface';
import { mountMarkdownView } from './markdown-view';

describe('mountMarkdownView (ui.createMarkdownView)', () => {
  beforeAll(() => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 16, width: 10, height: 16, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  });

  beforeEach(() => {
    const fakeApi: Partial<DreyApi> = {
      getConfig: () => Promise.resolve(normalizeAppConfig({})),
    };
    window.dreyApi = fakeApi as DreyApi;
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('mounts the host editor into a plain element and shows the content', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { content: '# Title\n\nsome **bold** text' });
    document.body.append(handle.element);
    expect(handle.element.querySelector('.cm-editor')).toBeTruthy();
    expect(handle.getContent()).toContain('some **bold** text');
    handle.dispose();
    expect(handle.element.isConnected).toBe(false);
  });

  it('replaces the text programmatically, also while read-only', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { readOnly: true, content: 'one' });
    handle.setContent('two');
    expect(handle.getContent()).toBe('two');
    handle.dispose();
  });

  it('mounts in the rendered view mode and still takes programmatic text', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'view', content: 'plain' });
    document.body.append(handle.element);
    handle.setContent('# Heading\n\nbody');
    expect(handle.getContent()).toBe('# Heading\n\nbody');
    handle.dispose();
  });

  it('keeps the selection when a refresh re-delivers mostly the same text', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'view', content: 'aaa\n\nbbb\n\nccc' });
    document.body.append(handle.element);
    const view = EditorView.findFromDOM(handle.element.querySelector('.cm-editor') as HTMLElement)!;
    view.dispatch({ selection: { anchor: 5, head: 8 } }); // "bbb"

    handle.setContent('aaa\n\nbbb\n\nccc\n\nddd'); // a line was appended
    expect(view.state.selection.main.from).toBe(5);
    expect(view.state.selection.main.to).toBe(8);

    handle.setContent('bbb\n\nccc\n\nddd'); // the head was trimmed
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('bbb');

    handle.setContent('bbb\n\nccc\n\nddd'); // nothing changed: no dispatch at all
    expect(handle.getContent()).toBe('bbb\n\nccc\n\nddd');
    handle.dispose();
  });

  it('builds the editor toolbar on request (SDK 1.84) and applies its actions to the view; a document view keeps the readable column class', () => {
    const plain = mountMarkdownView(TestBed.inject(Injector), { content: 'x' });
    expect(plain.toolbar).toBeNull();
    expect(plain.element.classList.contains('plugin-markdown-document')).toBe(true);
    plain.dispose();
    const compact = mountMarkdownView(TestBed.inject(Injector), { compact: true, content: 'x' });
    expect(compact.element.classList.contains('plugin-markdown-document')).toBe(false);
    compact.dispose();
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'source', content: 'bold me', toolbar: true });
    document.body.append(handle.element);
    document.body.append(handle.toolbar!);
    expect(handle.toolbar!.tagName).toBe('APP-MARKDOWN-TOOLBAR');
    expect(handle.toolbar!.classList.contains('fill')).toBe(true); // req-530: folds into … instead of wrapping
    expect(handle.toolbar!.querySelector('button')).not.toBeNull();
    const view = EditorView.findFromDOM(handle.element.querySelector('.cm-editor') as HTMLElement)!;
    view.dispatch({ selection: { anchor: 0, head: 4 } });
    handle.toolbar!.querySelector<HTMLButtonElement>('button[aria-label="Bold"], button[title^="Bold"]')?.click();
    expect(handle.getContent()).toBe('**bold** me');
    handle.dispose();
    expect(handle.toolbar!.isConnected).toBe(false);
  });

  it("hands no `/` → Formatting toolbar: its strip is the plugin's own and is drawn whatever the editor's pin says (req-728)", () => {
    TestBed.inject(EditorPrefsService).toolbar.set(false);
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'source', content: 'x', toolbar: true });
    document.body.append(handle.element);
    const view = EditorView.findFromDOM(handle.element.querySelector('.cm-editor') as HTMLElement)!;
    expect(MarkdownSurface.forView(view)?.formattingToolbar()).toBeNull();
    expect(handle.toolbar!.querySelector('.strip [data-item="bold"]')).not.toBeNull();
    handle.dispose();
  });

  it('applies a formatting action to the selection and switches the mode (SDK 1.57)', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'source', content: 'bold me' });
    document.body.append(handle.element);
    const view = EditorView.findFromDOM(handle.element.querySelector('.cm-editor') as HTMLElement)!;
    view.dispatch({ selection: { anchor: 0, head: 4 } });
    handle.format('bold');
    expect(handle.getContent()).toBe('**bold** me');
    view.dispatch({ selection: { anchor: 0 } });
    handle.format('task');
    expect(handle.getContent()).toBe('- [ ] **bold** me');
    handle.setMode('live');
    handle.setMode('source');
    expect(handle.getContent()).toBe('- [ ] **bold** me');
    handle.dispose();
  });

  it('colours the selection through the toolbar picker and renders it coloured, like a note tab (req-445)', async () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { mode: 'live', content: 'paint me please', toolbar: true });
    document.body.append(handle.element);
    document.body.append(handle.toolbar!);
    const view = EditorView.findFromDOM(handle.element.querySelector('.cm-editor') as HTMLElement)!;
    view.dispatch({ selection: { anchor: 0, head: 5 } });
    handle.toolbar!.querySelector<HTMLButtonElement>('[data-item="colour"]')!.click();
    TestBed.inject(ApplicationRef).tick();
    handle.toolbar!.querySelector<HTMLButtonElement>('app-text-colour-picker button[aria-label="Blue"]')!.click();
    expect(handle.getContent()).toBe('[paint]{.blue} me please');
    view.dispatch({ selection: { anchor: handle.getContent().length } });
    expect(handle.element.querySelector('.cm-content [class*="blue"]')?.textContent).toBe('paint');
    // The picker marks the colour at the selection when it opens again.
    view.dispatch({ selection: { anchor: 1, head: 3 } });
    handle.toolbar!.querySelector<HTMLButtonElement>('[data-item="colour"]')!.click();
    TestBed.inject(ApplicationRef).tick();
    expect(handle.toolbar!.querySelector('app-text-colour-picker button[aria-label="Blue"]')?.classList.contains('on')).toBe(true);
    handle.dispose();
  });

  it('ignores calls after dispose', () => {
    const handle = mountMarkdownView(TestBed.inject(Injector), { content: 'a' });
    handle.dispose();
    expect(() => handle.format('bold')).not.toThrow();
    expect(() => handle.setMode('live')).not.toThrow();
    expect(() => handle.setContent('b')).not.toThrow();
    expect(() => handle.dispose()).not.toThrow();
  });
});
