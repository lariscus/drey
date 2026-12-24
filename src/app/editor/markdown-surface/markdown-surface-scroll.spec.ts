import { ApplicationRef, ComponentRef, EnvironmentInjector, createComponent } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { DreyApi } from '../../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../../shared/app-config';
import { MarkdownSurface } from './markdown-surface';

/**
 * D-183: a freshly loaded document is put where it was left in the task that
 * loads it -- the offset, the leaving view's scroll snapshot and CodeMirror's
 * measurement all happen before an animation frame, so no frame paints the
 * swap alone.
 */
describe('MarkdownSurface puts a loaded document where it was left (D-183)', () => {
  const NOTE = Array.from({ length: 120 }, (_, i) => `line ${i}`).join('\n');

  beforeAll(() => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 16, width: 10, height: 16, toJSON: () => ({}) } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  });
  beforeEach(() => {
    window.dreyApi = { getConfig: () => Promise.resolve(normalizeAppConfig({})) } as unknown as DreyApi;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  function mount(): { ref: ComponentRef<MarkdownSurface>; view: EditorView } {
    const element = document.createElement('div');
    document.body.append(element);
    const ref = createComponent(MarkdownSurface, { environmentInjector: TestBed.inject(EnvironmentInjector), hostElement: element });
    TestBed.inject(ApplicationRef).attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    ref.instance.loadDocument(NOTE);
    const view = EditorView.findFromDOM(element.querySelector('.cm-editor') as HTMLElement)!;
    return { ref, view };
  }

  /** No animation frame ever runs: whatever the spec sees happened in its own task. */
  function holdFrames(): void {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
  }

  it('a load swaps the state of the one view: the editor is not rebuilt', () => {
    const { ref, view } = mount();
    const dom = view.dom;

    ref.instance.loadDocument('# Another note');

    expect(ref.instance.view).toBe(view);
    expect(view.dom).toBe(dom);
    expect(dom.isConnected).toBe(true);
    expect(view.state.doc.toString()).toBe('# Another note');
  });

  it('writes the remembered offset and hands the snapshot to the view, with no frame in between', () => {
    const { ref, view } = mount();
    const anchor = view.scrollSnapshot();
    ref.instance.loadDocument('# Another note');
    ref.instance.loadDocument(NOTE, { keepScroll: true });
    holdFrames();
    const dispatch = vi.spyOn(view, 'dispatch');

    ref.instance.restoreScroll(400, anchor);

    expect(view.scrollDOM.scrollTop).toBe(400);
    expect(dispatch).toHaveBeenCalledWith({ effects: anchor });
  });

  it('measures at once: a pending measurement runs in the call, not in the next frame', () => {
    const { ref, view } = mount();
    holdFrames();
    const read = vi.fn(() => null);
    view.requestMeasure({ read });
    expect(read).not.toHaveBeenCalled();

    ref.instance.settleLayout();

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('restoring settles the layout too', () => {
    const { ref, view } = mount();
    holdFrames();
    const read = vi.fn(() => null);
    view.requestMeasure({ read });

    ref.instance.restoreScroll(0);

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps the top for a load nobody restores, and the offset for one that will be', () => {
    const { ref, view } = mount();
    view.scrollDOM.scrollTop = 250;

    ref.instance.loadDocument(NOTE, { keepScroll: true });
    expect(view.scrollDOM.scrollTop).toBe(250);

    ref.instance.loadDocument(NOTE);
    expect(view.scrollDOM.scrollTop).toBe(0);
  });
});
