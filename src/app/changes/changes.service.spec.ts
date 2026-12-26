import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeStep } from '../../../shared/change-steps';
import type { ChangeStepsAt, UndoOutcome, UndoRequest } from '../../../shared/ipc/change-steps';
import { EditorService } from '../services/editor.service';
import type { OpenDoc } from '../services/open-doc';
import { ToastService } from '../states';
import { ChangesService, RECOUNT_IDLE_MS } from './changes.service';

const at: ChangeStepsAt = { vaultId: 'v', path: 'a.md' };
const step = (id: string, before: string, after: string): ChangeStep => ({ id, request: id, origin: 'assistant', at: 1, lastAt: 1, before, after });
const doc = (bufferContent: string): OpenDoc => ({ key: 'v::a.md', vaultId: 'v', path: 'a.md', kind: 'text', bufferContent, savedContent: bufferContent }) as OpenDoc;

describe('ChangesService', () => {
  const docs = signal<readonly OpenDoc[]>([]);
  let steps: ChangeStep[] = [];
  let outcomes: UndoOutcome[] = [];
  let asked: UndoRequest[] = [];
  let changed: (note: ChangeStepsAt) => void = () => undefined;
  let service: ChangesService;

  const settle = async (): Promise<void> => {
    TestBed.tick();
    await service.idle();
  };

  beforeEach(() => {
    [steps, outcomes, asked] = [[], [], []];
    docs.set([]);
    vi.stubGlobal('dreyApi', {
      listChangeSteps: async () => steps,
      undoChangeSteps: async (request: UndoRequest) => {
        asked.push(request);
        return outcomes.shift() ?? { kind: 'done', unsaved: false };
      },
      finishChangeSteps: async () => undefined,
      onChangeStepsChanged: (listener: typeof changed) => {
        changed = listener;
        return () => undefined;
      },
    });
    TestBed.configureTestingModule({
      providers: [{ provide: EditorService, useValue: { openDocs: docs, docFor: (key: string) => docs().find((one) => one.key === key) ?? null, openFile: vi.fn() } }],
    });
    service = TestBed.inject(ChangesService);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows what is still open when a note opens again, and nothing once it is done', async () => {
    steps = [step('s1', 'a\n\nb\n', 'A\n\nb\n')];
    docs.set([doc('A\n\nb\n')]);
    await settle();
    expect(service.of('v::a.md')?.shown()?.places).toHaveLength(1);
    steps = [];
    changed(at);
    await settle();
    expect(service.of('v::a.md')).toBeNull();
  });

  it('is about the last request, all of them on his word, and begins a new request with its result', async () => {
    steps = [step('s1', 'a\n\nb\n', 'A\n\nb\n'), step('s2', 'A\n\nb\n', 'A\n\nB\n')];
    docs.set([doc('A\n\nB\n')]);
    await settle();
    const note = service.of('v::a.md')!;
    expect(note.range()).toEqual({ first: 's2', last: 's2' });
    note.all.set(true);
    note.view.set('changes');
    expect(note.range()).toEqual({ first: 's1', last: 's2' });
    expect(note.shown()?.places).toHaveLength(2);
    steps = [...steps, step('s3', 'A\n\nB\n', 'A\n\nBB\n')];
    docs.set([doc('A\n\nBB\n')]);
    changed(at);
    await settle();
    expect([note.view(), note.all(), note.range()?.last]).toEqual(['result', false, 's3']);
  });

  it('hands the drawing the text the places are in, and takes one place back by its id', async () => {
    steps = [step('s1', 'a\n\nb\n', 'A\n\nB\n')];
    docs.set([doc('A\n\nB\n')]);
    await settle();
    const shown = service.shownNotes().get('v::a.md')!;
    expect([shown.now, shown.mode, shown.places.length]).toEqual(['A\n\nB\n', 'result', 2]);
    service.of('v::a.md')!.view.set('changes');
    expect(service.shownNotes().get('v::a.md')?.mode).toBe('changes');
    shown.undo(shown.places[1]!.id);
    expect(asked).toEqual([{ ...at, range: { first: 's1', last: 's1' }, place: shown.places[1]!.id }]);
    docs.set([]);
    TestBed.tick();
    expect(service.shownNotes().size).toBe(0);
  });

  it('counts none of his typing, and no blank line', async () => {
    vi.useFakeTimers();
    steps = [step('s1', 'a\n\nb\n', 'A\n\nb\n')];
    docs.set([doc('A\n\nb\n')]);
    await settle();
    docs.set([doc('A\n\nb and mine\n\n\n')]);
    TestBed.tick();
    vi.advanceTimersByTime(RECOUNT_IDLE_MS);
    expect(service.of('v::a.md')?.shown()?.places).toHaveLength(1);
    docs.set([doc('a\n\nb and mine\n\n\n')]);
    TestBed.tick();
    vi.advanceTimersByTime(RECOUNT_IDLE_MS);
    expect(service.of('v::a.md')).toBeNull();
  });

  it('asks him where he wrote in the same place, and sends nothing when he cancels', async () => {
    const ask: UndoOutcome = { kind: 'ask', clashes: [{ from: 0, to: 2, now: 'A mine\n', before: 'a\n' }] };
    outcomes = [ask];
    const range = { first: 's1', last: 's1' };
    const cancelled = service.undo(at, range);
    await vi.waitFor(() => expect(service.question()).not.toBeNull());
    service.question()!.answer(null);
    await cancelled;
    expect(asked).toHaveLength(1);
    expect(service.question()).toBeNull();
    outcomes = [ask, { kind: 'done', unsaved: true }];
    const answered = service.undo(at, range);
    await vi.waitFor(() => expect(service.question()).not.toBeNull());
    service.question()!.answer(['before']);
    await answered;
    expect(asked.at(-1)?.settled).toEqual({ clashes: ask.kind === 'ask' ? ask.clashes : [], answers: ['before'] });
    expect(TestBed.inject(ToastService).current()?.text).toBe('Undone in the open tab, which is not saved yet');
  });

  it('says so when nothing was undone', async () => {
    outcomes = [{ kind: 'not-written' }];
    await service.undo(at, { first: 's1', last: 's1' });
    expect(TestBed.inject(ToastService).current()).toMatchObject({ kind: 'error' });
  });
});
