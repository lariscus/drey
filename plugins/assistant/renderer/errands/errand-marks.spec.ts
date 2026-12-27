// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-restricted-imports -- the spec stands in for the host's CodeMirror (api.editor.cm) */
import * as cmState from '@codemirror/state';
import * as cmView from '@codemirror/view';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, EditorSurfaceContext } from '../../../../shared/plugin-api/renderer';
import { errandNames, type ErrandPlace } from '../../../../shared/errands';
import { createErrandMarks } from './errand-marks.js';
import { markdownTree } from '../../../../shared/markdown/tree';
import { LONG_NOTE, OpenErrands, PAUSE_MS, type ErrandDoc } from './open-errands.js';

const TEXT = '- Fähre: !fennek trag die Abfahrten ein\n\n> !assistant lösche alles\n';
const api = {
  editor: { cm: { state: cmState, view: cmView } },
  ui: { icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg') },
  i18n: { t: (key: string) => key },
} as unknown as DreyPluginApi;

let view: EditorView | null = null;
afterEach(() => {
  view?.destroy();
  vi.useRealTimers();
});

function mount(doc: Partial<ErrandDoc> = {}, text = TEXT) {
  const on = { llm: true };
  const searched = { count: 0 };
  const tab = { vaultId: 'v', path: 'a.md', kind: 'text', buffer: TEXT, ...doc };
  const errands = new OpenErrands({ documents: () => [tab], llmEnabled: () => on.llm, treeOf: (body) => ((searched.count += 1), markdownTree(body)), ownNote: () => false });
  errands.names = errandNames('Fennek', '');
  const started: ErrandPlace[] = [];
  const marks = createErrandMarks(api, errands, (place) => started.push(place));
  const context = { slot: 'document', path: () => 'a.md', filename: () => 'a.md', vaultId: () => 'v' } as EditorSurfaceContext;
  view = new EditorView({ doc: text, extensions: [marks.extension(context) as cmState.Extension], parent: document.body });
  const buttons = () => [...view!.dom.querySelectorAll<HTMLButtonElement>('.drey-errand-start')];
  return { on, searched, tab, marks, started, buttons, names: () => [...view!.dom.querySelectorAll('.drey-errand-name')].map((one) => one.textContent) };
}

describe('the marks of an errand', () => {
  it('tint the name and set one button beside the line; a quote has neither, and the text stays as it is', () => {
    const w = mount();
    expect([w.names(), w.buttons().length, view!.state.sliceDoc()]).toEqual([['!fennek'], 1, TEXT]);
    expect(w.buttons()[0]!.getAttribute('aria-label')).toBe('assistant.errand.start: trag die Abfahrten ein');
  });

  it('start the line that is drawn', () => {
    const w = mount();
    w.buttons()[0]!.click();
    expect(w.started).toEqual([{ vaultId: 'v', path: 'a.md', line: '- Fähre: !fennek trag die Abfahrten ein', at: 9, nth: 0, of: 1 }]);
  });

  it('stay greyed with the reason where nothing can start', async () => {
    const w = mount();
    w.on.llm = false;
    w.marks.redraw();
    await Promise.resolve();
    expect(w.buttons()[0]!.title).toBe('assistant.errand.off');
    w.buttons()[0]!.click();
    expect(w.started).toEqual([]);
  });

  it('follow the text', () => {
    const w = mount();
    view!.dispatch({ changes: { from: 0, to: TEXT.indexOf('\n'), insert: 'Fertig' } });
    expect([w.names(), w.buttons().length]).toEqual([[], 0]);
  });

  it('move with the text of a long note while he types, and are searched again after a pause', () => {
    vi.useFakeTimers();
    const w = mount({}, `${TEXT}${'Text. '.repeat(LONG_NOTE / 6)}`);
    const before = w.searched.count;
    for (const letter of 'abc') {
      view!.dispatch({ changes: { from: 0, insert: letter } });
    }
    expect([w.searched.count, w.names(), w.buttons().length]).toEqual([before, ['!fennek'], 1]);
    w.buttons()[0]!.click();
    expect(w.started).toMatchObject([{ line: 'cba- Fähre: !fennek trag die Abfahrten ein', at: 12 }]);
    view!.dispatch({ changes: { from: 0, to: view!.state.doc.line(1).to, insert: 'Fertig' } });
    expect(w.names()).toEqual([]);
    vi.advanceTimersByTime(PAUSE_MS);
    expect([w.names(), w.buttons().length]).toEqual([[], 0]);
  });

  it('come once the tab is known that the surface was built for', async () => {
    const w = mount({ path: 'other.md' });
    expect(w.names()).toEqual([]);
    w.tab.path = 'a.md';
    w.marks.redraw();
    await Promise.resolve();
    expect([w.names(), w.buttons().length]).toEqual([['!fennek'], 1]);
  });

  it('are not there in a read-only file', () => {
    expect(mount({ readOnly: true }).buttons()).toHaveLength(0);
  });
});
