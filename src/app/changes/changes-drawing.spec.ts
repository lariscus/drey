// @vitest-environment jsdom
import { runInInjectionContext, Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeOf, undoPlace, undoWhole, type ChangeStep } from '../../../shared/change-steps';
import type { UndoOutcome, UndoRequest } from '../../../shared/ipc/change-steps';
import { registerChangesView } from '../changes-view';
import { EditorExtensionRegistry } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import type { OpenDoc } from '../services/open-doc';
import { ChangesService, RECOUNT_IDLE_MS } from './changes.service';
import { registerChanges } from './changes-drawing';

/** What the text shows of a change after an Undo in an unsaved tab: main writes it there and says nothing more. */
const KEY = 'v::a.md';
const BEFORE = 'Eins zieht um.\n\nZwei bleibt.\n\nDrei bleibt.\n\nVier war hier.\n';
/** The first paragraph moved down, which is a place at each end; the last one says something else. */
const NOW = 'Zwei bleibt.\n\nDrei bleibt.\n\nEins zieht um.\n\nVier ist hier.\n';
const STEP: ChangeStep = { id: 's1', request: 'r1', origin: 'assistant', at: 1, lastAt: 1, before: BEFORE, after: NOW };

describe('the drawing after an Undo that is not saved', () => {
  const docs = signal<readonly OpenDoc[]>([]);
  let view: EditorView;
  let changes: ChangesService;

  /** The tab's text, as the editor takes it: replaced as a whole. */
  function write(text: string): void {
    docs.set([{ key: KEY, vaultId: 'v', path: 'a.md', kind: 'text', bufferContent: text, savedContent: NOW } as OpenDoc]);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  }

  async function undo({ place, range }: UndoRequest): Promise<UndoOutcome> {
    const now = view.state.doc.toString();
    const change = changeOf([STEP], range)!;
    const plan = place === undefined ? undoWhole(now, change) : undoPlace(now, change, place);
    expect(plan.kind).toBe('write');
    write(plan.kind === 'write' ? plan.text : '');
    TestBed.tick();
    return { kind: 'done', unsaved: true };
  }

  const settle = async (): Promise<void> => {
    TestBed.tick();
    await changes.idle();
    TestBed.tick();
  };
  const drawn = (selector: string): string[] => [...view.contentDOM.querySelectorAll(selector)].map((part) => part.textContent);
  const marks = (): Record<string, string[]> => ({ gone: drawn('.cm-change-gone'), added: drawn('.cm-change-added'), del: drawn('del'), ins: drawn('ins') });
  const ALL = { gone: ['Eins zieht um.'], added: ['Eins zieht um.'], del: ['war'], ins: ['ist'] };
  const NONE = { gone: [], added: [], del: [], ins: [] };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubGlobal('dreyApi', { listChangeSteps: async () => [STEP], undoChangeSteps: undo, finishChangeSteps: async () => undefined, findChangeStep: async () => null });
    TestBed.configureTestingModule({
      providers: [{ provide: EditorService, useValue: { openDocs: docs, activePath: () => null, docFor: () => docs()[0] ?? null, openFile: vi.fn() } }],
    });
    changes = TestBed.inject(ChangesService);
    runInInjectionContext(TestBed.inject(Injector), () => {
      registerChangesView();
      registerChanges();
    });
    const context = { slot: 'document' as const, path: () => 'a.md', filename: () => 'a.md', vaultId: () => 'v' };
    view = new EditorView({ doc: NOW, extensions: TestBed.inject(EditorExtensionRegistry).extensionsFor('document', context) as Extension[] });
    write(NOW);
    await settle();
    changes.of(KEY)!.view.set('changes');
    await settle();
  });

  afterEach(() => {
    view.destroy();
    docs.set([]);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows both ends of a moved paragraph gone when one is taken back, at once, and the other place as it was', async () => {
    expect(marks()).toEqual(ALL);
    const shown = changes.shownNotes().get(KEY)!;
    expect(shown.places).toHaveLength(3);
    await changes.undo({ vaultId: 'v', path: 'a.md' }, { first: 's1', last: 's1' }, shown.places.find((place) => place.change === 'inserted')!.id);
    await settle();
    expect(view.state.doc.toString()).toBe(BEFORE.replace('war', 'ist'));
    expect(marks()).toEqual({ ...NONE, del: ['war'], ins: ['ist'] });
    expect(changes.of(KEY)?.shown()?.places).toHaveLength(1);
  });

  it('shows nothing after the Undo of the request, at once, and all of it again when he takes that back', async () => {
    await changes.undo({ vaultId: 'v', path: 'a.md' }, { first: 's1', last: 's1' });
    await settle();
    expect(marks()).toEqual(NONE);
    expect(changes.of(KEY)).toBeNull();
    write(NOW);
    TestBed.tick();
    vi.advanceTimersByTime(RECOUNT_IDLE_MS);
    await settle();
    expect(changes.of(KEY)?.shown()?.places).toHaveLength(3);
    expect(marks()).toEqual(ALL);
  });
});
