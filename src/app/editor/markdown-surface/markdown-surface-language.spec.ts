import { ApplicationRef, ComponentRef, EnvironmentInjector, createComponent } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { language } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { DreyApi } from '../../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../../shared/app-config';
import { MarkdownSurface } from './markdown-surface';

/** A tab switch between a code file and a note: each shows in its own language. */
describe('MarkdownSurface language by tab (D-105)', () => {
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

  function mount(inputs: Record<string, unknown>): { ref: ComponentRef<MarkdownSurface>; view: EditorView } {
    const element = document.createElement('div');
    document.body.append(element);
    const ref = createComponent(MarkdownSurface, { environmentInjector: TestBed.inject(EnvironmentInjector), hostElement: element });
    for (const [name, value] of Object.entries(inputs)) {
      ref.setInput(name, value);
    }
    TestBed.inject(ApplicationRef).attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    const view = EditorView.findFromDOM(element.querySelector('.cm-editor') as HTMLElement)!;
    return { ref, view };
  }

  const settle = async (ref: ComponentRef<MarkdownSurface>, until: () => boolean): Promise<boolean> => {
    for (let i = 0; i < 80; i++) {
      ref.changeDetectorRef.detectChanges();
      if (until()) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return until();
  };

  const NOTE = '---\ntitle: Note\n---\n\n# Title\n\n```ts\nconst a = 1;\n```\n';

  it('a note opened after a code file is Markdown again, in the mode of its tab', async () => {
    const { ref, view } = mount({ mode: 'live', foldFrontmatter: true, languageFilename: 'Note.md' });
    ref.instance.loadDocument(NOTE);
    expect(view.state.facet(language)?.name).toBe('markdown');

    ref.setInput('languageFilename', 'counter.ts');
    ref.setInput('mode', 'source');
    ref.changeDetectorRef.detectChanges();
    ref.instance.loadDocument('const a = 1;\n');
    expect(await settle(ref, () => view.state.facet(language)?.name === 'typescript')).toBe(true);

    ref.setInput('languageFilename', 'Note.md');
    ref.setInput('mode', 'live');
    ref.changeDetectorRef.detectChanges();
    ref.instance.loadDocument(NOTE);
    expect(await settle(ref, () => view.state.facet(language)?.name === 'markdown')).toBe(true);
    expect(view.dom.querySelector('.cm-fm-pill')).not.toBeNull();
    ref.destroy();
  });
});
