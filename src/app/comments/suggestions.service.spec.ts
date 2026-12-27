import { TestBed } from '@angular/core/testing';
import { EditorService } from '../services/editor.service';
import { CommentsService } from './comments.service';
import { SuggestionsService } from './suggestions.service';

interface Change {
  from: number;
  to: number;
  insert: string;
}

/** SDK 1.116 (req-684): `acceptOpen` puts every open change of a note open in a tab into its buffer. */
describe('SuggestionsService.acceptOpen', () => {
  const KEY = 'v1::concepts/nuts.md';
  /** The places of each open change (req-830: a change has one or more). */
  const places = new Map<string, readonly Change[]>([
    ['s1', [{ from: 0, to: 4, insert: 'NUTS' }]],
    ['s2', [{ from: 9, to: 13, insert: 'ten' }]],
  ]);
  const thread = (id: string, resolved: boolean, suggestion: boolean) => ({
    root: { id, resolved, type: suggestion ? 'suggestion' : undefined, x_drey_proposed: suggestion ? 'x' : undefined },
    places: [{ status: 'exact', from: 0, to: 1 }],
  });
  const BUFFER = 'Nuts and then more text';
  let buffer = BUFFER;
  /** D-280: changes found in the text whose places no longer fit it. */
  const unfit = new Set<string>();
  const flat = (ids: readonly string[]): Change[] => ids.flatMap((id) => places.get(id) ?? []);

  let docPresent: boolean;
  let writable: boolean;
  let view: { dispatch: ReturnType<typeof vi.fn>; state: { doc: { toString(): string } } } | undefined;
  const surface = () => ({ dispatch: vi.fn(), state: { doc: { toString: () => BUFFER } } });
  const refresh = vi.fn();
  const settle = vi.fn();
  const persist = vi.fn(async () => undefined);
  const updateBuffer = vi.fn();
  let svc: SuggestionsService;

  beforeEach(() => {
    places.clear();
    places.set('s1', [{ from: 0, to: 4, insert: 'NUTS' }]);
    places.set('s2', [{ from: 9, to: 13, insert: 'ten' }]);
    docPresent = true;
    writable = true;
    view = undefined;
    settle.mockClear();
    persist.mockClear();
    updateBuffer.mockClear();
    refresh.mockClear();
    buffer = BUFFER;
    unfit.clear();
    const review = {
      get writable() {
        return writable;
      },
      changesFor: (id: string, text: string) => (text !== buffer || unfit.has(id) ? null : (places.get(id) ?? null)),
      settle,
      threads: () => [...[...places.keys()].sort().map((id) => thread(id, false, true)), thread('c1', false, false), thread('c2', true, false)],
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { docFor: () => (docPresent ? { bufferContent: buffer } : null), updateBuffer } },
        { provide: CommentsService, useValue: { loadedFor: () => null, latest: async () => review, viewOf: () => view, persist, refresh } },
      ],
    });
    svc = TestBed.inject(SuggestionsService);
  });

  it('answers null when no tab holds the note', async () => {
    docPresent = false;
    expect(await svc.acceptOpen('v1', 'concepts/nuts.md')).toBeNull();
    expect(persist).not.toHaveBeenCalled();
  });

  it('through a surface that shows the note the changes go in as one transaction', async () => {
    view = surface();
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch).toHaveBeenCalledOnce();
    expect(view.dispatch).toHaveBeenCalledWith({ changes: flat(['s1', 's2']), userEvent: 'input.suggestion' });
    expect(updateBuffer).not.toHaveBeenCalled();
    expect(result).toEqual({ accepted: 2, comments: 1 });
  });

  it('with no surface the changes go into the tab buffer, last first so the offsets hold', async () => {
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(updateBuffer).toHaveBeenCalledWith(KEY, 'NUTS and ten more text');
    expect(result?.accepted).toBe(2);
  });

  it('settles every accepted change and persists the sidecar once', async () => {
    await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(settle.mock.calls).toEqual([
      ['s1', 'accepted'],
      ['s2', 'accepted'],
    ]);
    expect(persist).toHaveBeenCalledExactlyOnceWith(KEY);
  });

  it('counts only the open comment threads that are no changes', async () => {
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(result?.comments).toBe(1);
  });

  it('changes nothing for a sidecar the host cannot write', async () => {
    writable = false;
    expect(await svc.acceptOpen('v1', 'concepts/nuts.md')).toEqual({ accepted: 0, comments: 0 });
    expect(updateBuffer).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
  });

  it('req-830: every place of a change goes in, in one transaction and one undo step', async () => {
    view = surface();
    places.set('s3', [
      { from: 16, to: 17, insert: 'more' },
      { from: 20, to: 22, insert: 'xt' },
    ]);
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch).toHaveBeenCalledWith({ changes: flat(['s1', 's2', 's3']), userEvent: 'input.suggestion' });
    expect(settle.mock.calls).toEqual([
      ['s1', 'accepted'],
      ['s2', 'accepted'],
      ['s3', 'accepted'],
    ]);
    expect(result).toEqual({ accepted: 3, comments: 1 });
  });

  it('req-830: a change with a place that overlaps an earlier edit stays open as a whole, never in part', async () => {
    view = surface();
    places.set('s3', [
      { from: 16, to: 17, insert: 'more' },
      { from: 2, to: 3, insert: 'inside s1' },
    ]);
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch).toHaveBeenCalledWith({ changes: flat(['s1', 's2']), userEvent: 'input.suggestion' });
    expect(settle.mock.calls).toEqual([
      ['s1', 'accepted'],
      ['s2', 'accepted'],
    ]);
    expect(result).toEqual({ accepted: 2, comments: 1 });
  });

  it('D-280: a change one of whose places no longer fits the text goes in not at all; the others do', async () => {
    view = surface();
    unfit.add('s2');
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch).toHaveBeenCalledWith({ changes: flat(['s1']), userEvent: 'input.suggestion' });
    expect(settle.mock.calls).toEqual([['s1', 'accepted']]);
    // It stays open, detached now: the cards are drawn anew so its card says so.
    expect(refresh).toHaveBeenCalledWith(KEY);
    expect(result).toEqual({ accepted: 1, comments: 1 });
  });

  it('D-280: when no change fits, nothing is written into the text or the sidecar', async () => {
    view = surface();
    unfit.add('s1');
    unfit.add('s2');
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
    expect(persist).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledWith(KEY);
    expect(result).toEqual({ accepted: 0, comments: 1 });
  });

  it('without a surface the places go in last first by their place in the text, whatever the order of the changes', async () => {
    buffer = 'aaaa bbbb cccc';
    places.clear();
    places.set('s1', [
      { from: 0, to: 4, insert: 'AAAAAA' },
      { from: 10, to: 14, insert: 'C' },
    ]);
    places.set('s2', [{ from: 5, to: 9, insert: 'B' }]);
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(updateBuffer).toHaveBeenCalledWith(KEY, 'AAAAAA B C');
    expect(result?.accepted).toBe(2);
  });

  it('without a surface two insertions at one point come out in the order a surface gives them', async () => {
    buffer = 'aaaa bbbb';
    places.clear();
    places.set('s1', [{ from: 4, to: 4, insert: 'A' }]);
    places.set('s2', [{ from: 4, to: 4, insert: 'B' }]);
    await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(updateBuffer).toHaveBeenCalledWith(KEY, 'aaaaAB bbbb');
    view = { dispatch: vi.fn(), state: { doc: { toString: () => buffer } } };
    await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(view.dispatch.mock.calls[0]![0].changes).toEqual([
      { from: 4, to: 4, insert: 'A' },
      { from: 4, to: 4, insert: 'B' },
    ]);
  });

  it('one that brings the text of a change left out for another stays open', async () => {
    buffer = 'aaaa bbbb cccc';
    places.clear();
    places.set('s1', [{ from: 0, to: 9, insert: 'whole' }]);
    places.set('s2', [{ from: 5, to: 9, insert: 'B' }, { from: 10, to: 14, insert: 'C' }]);
    places.set('s3', [{ from: 5, to: 9, insert: 'B' }, { from: 10, to: 14, insert: 'C' }]);
    const result = await svc.acceptOpen('v1', 'concepts/nuts.md');
    expect(updateBuffer).toHaveBeenCalledWith(KEY, 'whole cccc');
    expect(settle.mock.calls).toEqual([['s1', 'accepted']]);
    expect(result?.accepted).toBe(1);
  });
});
