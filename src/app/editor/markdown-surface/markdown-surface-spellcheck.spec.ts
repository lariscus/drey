import { ApplicationRef, ComponentRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createComponent } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { DreyApi } from '../../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../../shared/app-config';
import { flaggedWords, settleSpellcheck, SpellcheckSource } from '../spellcheck/spellcheck';
import { MarkdownSurface } from './markdown-surface';

/** req-359: the reading view carries no spellcheck; Live Preview and Source keep it, switching at once. */
describe('MarkdownSurface spellcheck by mode (req-359)', () => {
  const source: SpellcheckSource = {
    enabled: () => true,
    check: async (words) => new Set(words.filter((w) => w === 'wrongg')),
    suggest: async () => [],
    blockLanguage: () => 'en',
  };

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
    ref.instance.loadDocument('# A wrongg heading\n\nsome wrongg text');
    const view = EditorView.findFromDOM(element.querySelector('.cm-editor') as HTMLElement)!;
    return { ref, view };
  }

  /**
   * The surface's inputs applied and the spellcheck's verdict in: the check a
   * view has waiting runs now and is awaited (`settleSpellcheck`), where the
   * view carries none there is nothing to wait for. No clock: the typing
   * pause and a poll made this spec as slow as the machine was busy.
   */
  const settled = async (ref: ComponentRef<MarkdownSurface>, view: EditorView): Promise<void> => {
    ref.changeDetectorRef.detectChanges();
    await settleSpellcheck(view);
  };

  it('underlines in Live Preview and Source, and not in the reading view', async () => {
    for (const mode of ['live', 'source'] as const) {
      const { ref, view } = mount({ mode, spellcheck: source });
      await settled(ref, view);
      expect(flaggedWords(view).map((f) => f.word), mode).toEqual(['wrongg', 'wrongg']);
      ref.destroy();
    }
    const reading = mount({ mode: 'view', spellcheck: source });
    await settled(reading.ref, reading.view);
    expect(flaggedWords(reading.view)).toEqual([]);
    expect(reading.view.dom.querySelector('.cm-spell-error')).toBeNull();
    reading.ref.destroy();
  });

  it('drops the underlines when the tab goes to the reading view and brings them back on the way out, without a reload', async () => {
    const { ref, view } = mount({ mode: 'live', spellcheck: source });
    await settled(ref, view);
    expect(flaggedWords(view).length).toBeGreaterThan(0);
    ref.setInput('mode', 'view');
    await settled(ref, view);
    expect(flaggedWords(view)).toEqual([]);
    expect(view.dom.querySelector('.cm-spell-error')).toBeNull();
    ref.setInput('mode', 'source');
    await settled(ref, view);
    expect(flaggedWords(view).length).toBeGreaterThan(0);
    ref.destroy();
  });

  it('a read-only surface carries none either', async () => {
    const { ref, view } = mount({ mode: 'live', readOnly: true, spellcheck: source });
    await settled(ref, view);
    expect(flaggedWords(view)).toEqual([]);
    ref.destroy();
  });
});
