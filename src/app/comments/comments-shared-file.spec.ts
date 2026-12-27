import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { reviewMarksField } from '@markdown-surface/review-marks';
import type { CommentAnswer, CommentReviseRequest } from '../../../shared/plugin-api/renderer';
import type { MrsfComment, MrsfSidecar } from '../../../shared/review';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { ToastService } from '../states';
import { CommentOutbox } from './comment-outbox.service';
import { CommentRevisers } from './comment-revisers.service';
import { CommentsService } from './comments.service';
import { ProposalsService } from './proposals';
import { ReviewBridge } from './review-bridge.fixture';
import { SuggestionsService } from './suggestions.service';

const KEY = 'v1::plan.md';
const PATH = 'plan.md';
const BUFFER = '# Plan\n\nOne goal.\n\nTwo owners.\n';
const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };

const comment = (id: string, over: Partial<MrsfComment> = {}): MrsfComment => ({ id, author: 'Paul', timestamp: '2026-12-22T10:00:00Z', text: `By ${id}`, resolved: false, line: 5, selected_text: 'Two owners', ...over });
const proposal = (id: string, over: Partial<MrsfComment> = {}): MrsfComment => comment(id, { author: 'Pia', type: 'suggestion', end_line: 5, start_column: 0, end_column: 10, x_drey_proposed: 'Three owners', ...over });

/** The comments file has other writers beside this window: main (the Assistant's and MCP's tools) and Drey Service (the crew). */
describe('the window beside other writers of a comments file', () => {
  let bridge: ReviewBridge;
  let svc: CommentsService;
  let suggestions: SuggestionsService;
  let toast: ReturnType<typeof vi.fn>;
  let view: EditorView;
  let openDocs: ReturnType<typeof signal<(typeof doc)[]>>;

  const inFile = (): Map<string, MrsfComment> => {
    const all = new Map<string, MrsfComment>();
    bridge.elsewhere(PATH, (sidecar: MrsfSidecar) => sidecar.comments().forEach((c) => all.set(c.id, c)));
    return all;
  };
  const write = async (text: string, word = 'One goal'): Promise<string> => {
    const from = BUFFER.indexOf(word);
    svc.draft.set({ key: KEY, from, to: from + word.length, text: word });
    await svc.submitDraft(text);
    return [...inFile().values()].find((c) => c.text === text)?.id ?? '';
  };

  beforeEach(async () => {
    bridge = new ReviewBridge('Robert');
    openDocs = signal([doc]);
    toast = vi.fn();
    (window as unknown as { dreyApi: unknown }).dreyApi = bridge.api;
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs, docFor: (key: string) => openDocs().find((one) => one.key === key) ?? null, takesNoText: () => false } },
        { provide: LogService, useValue: { record: vi.fn() } },
        { provide: ToastService, useValue: { show: toast } },
      ],
    });
    svc = TestBed.inject(CommentsService);
    suggestions = TestBed.inject(SuggestionsService);
    TestBed.inject(ProposalsService);
    // Main writes into the open tab, which is saved with it.
    bridge.accept = ({ before, edits }) => {
      view.dispatch({ changes: edits.map((edit) => ({ ...edit })) });
      openDocs.update(([one]) => [{ ...one!, bufferContent: view.state.doc.toString(), savedContent: before }]);
      return { kind: 'done', unsaved: true };
    };
    view = new EditorView({ state: EditorState.create({ doc: BUFFER, extensions: reviewMarksField }) });
    svc.attach(view, () => KEY);
    await svc.load(KEY);
  });

  afterEach(() => {
    view.destroy();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('a comment another writer added since the note was opened stays, and shows after his own', async () => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.add(comment('w1')));
    await write('Mine');
    expect([...inFile().values()].map((c) => c.text).sort()).toEqual(['By w1', 'Mine']);
    expect(svc.loadedFor(KEY)!.threads()).toHaveLength(2);
  });

  it('a write that failed is kept and goes in with the next one', async () => {
    bridge.failure = new Error('the note is being written by another process');
    await write('First');
    expect(svc.writeFailed(KEY)).toBe(true);
    expect(svc.loadedFor(KEY)!.threads()).toHaveLength(1);
    bridge.failure = null;
    bridge.elsewhere(PATH, (sidecar) => sidecar.add(comment('w1')));
    await write('Second', 'Two owners');
    expect([...inFile().values()].map((c) => c.text).sort()).toEqual(['By w1', 'First', 'Second']);
    expect(svc.writeFailed(KEY)).toBe(false);
  });

  it('a write that failed is there again when the tab was closed and opened, and shows', async () => {
    bridge.failure = new Error('EPERM');
    await write('First');
    openDocs.set([]);
    TestBed.tick();
    expect(svc.loadedFor(KEY)).toBeNull();
    openDocs.set([doc]);
    await svc.load(KEY);
    expect(svc.loadedFor(KEY)!.threads()).toHaveLength(1);
    bridge.failure = null;
    await TestBed.inject(CommentOutbox).flush(KEY);
    expect([...inFile().values()].map((c) => c.text)).toEqual(['First']);
  });

  it('an accepted change whose write failed is settled when the note is saved', async () => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.add(proposal('s1')));
    await svc.latest(KEY);
    bridge.failure = new Error('EPERM');
    await suggestions.accept(['s1'], KEY);
    expect(inFile().get('s1')?.resolved).toBe(false);
    bridge.failure = null;
    const text = view.state.doc.toString();
    expect(text).toContain('Three owners');
    openDocs.set([{ ...doc, bufferContent: text, savedContent: text }]);
    TestBed.tick();
    await vi.waitFor(() => expect(inFile().get('s1')?.x_drey_outcome).toBe('accepted'));
  });

  it('a comment stays where the editor carried it when his next write reads the file back', async () => {
    const id = await write('Mine');
    const review = svc.loadedFor(KEY)!;
    review.applyMapped(review.marks().map((m) => ({ ...m, from: m.from + 3, to: m.to + 3 })));
    const at = review.threads()[0]!.place.from;
    await svc.reply(id, 'And more.');
    expect(review.threads()[0]!.place.from).toBe(at);
  });

  it('an open change is accepted; one settled elsewhere since is not, and the note keeps its text', async () => {
    bridge.elsewhere(PATH, (sidecar) => {
      sidecar.add(proposal('s1'));
      sidecar.add(proposal('s0', { line: 3, end_line: 3, end_column: 8, selected_text: 'One goal', x_drey_proposed: 'One aim' }));
    });
    await svc.latest(KEY);
    await suggestions.accept(['s0'], KEY);
    const accepted = BUFFER.replace('One goal', 'One aim');
    expect(view.state.doc.toString()).toBe(accepted);
    expect(inFile().get('s0')?.x_drey_outcome).toBe('accepted');
    bridge.elsewhere(PATH, (sidecar) => sidecar.update('s1', { resolved: true, x_drey_outcome: 'superseded' }));
    await suggestions.accept(['s1'], KEY);
    expect(view.state.doc.toString()).toBe(accepted);
    expect(inFile().get('s1')?.x_drey_outcome).toBe('superseded');
  });

  it('a decision on a thread that went meanwhile is said', async () => {
    const id = await write('Mine');
    bridge.elsewhere(PATH, (sidecar) => sidecar.remove(id));
    await svc.setResolved(id, true, KEY);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(svc.loadedFor(KEY)!.threads()).toEqual([]);
  });

  it('says where the comments of a moved note are when they could not go along', () => {
    bridge.leftBehind({ kind: 'stayed', vaultId: 'v1', path: 'done/plan.md', commentFile: 'plan.md.review.yaml' });
    expect(toast).toHaveBeenCalledWith({ text: expect.stringContaining('plan.md.review.yaml'), kind: 'error' });
  });

  it('Reject settles only the open changes of this app, never a suggestion of another tool or a settled one', async () => {
    const { x_drey_proposed: _own, ...foreign } = proposal('f1', { author: 'mrsf-lint' });
    bridge.elsewhere(PATH, (sidecar) => {
      sidecar.add(proposal('s1'));
      sidecar.add(foreign);
      sidecar.add(proposal('s2', { resolved: true, x_drey_outcome: 'accepted' }));
    });
    await svc.latest(KEY);
    await suggestions.reject(['s1', 'f1', 's2'], KEY);
    const now = inFile();
    expect(['s1', 'f1', 's2'].map((id) => [now.get(id)?.resolved, now.get(id)?.x_drey_outcome])).toEqual([[true, 'rejected'], [false, undefined], [true, 'accepted']]);
  });

  describe('a change that reads differently than when he looked at it', () => {
    const two = proposal('s1', {
      line: 3,
      end_line: 3,
      end_column: 8,
      selected_text: 'One goal',
      x_drey_proposed: 'One aim',
      x_drey_places: [{ line: 5, end_line: 5, start_column: 0, end_column: 10, selected_text: 'Two owners', x_drey_proposed: 'Three owners' }],
    });

    it('is not accepted there: only the place that still says the same goes in, and he is told', async () => {
      bridge.elsewhere(PATH, (sidecar) => sidecar.add(two));
      await svc.latest(KEY);
      TestBed.tick();
      // She takes one of its places back: the change keeps its id.
      bridge.elsewhere(PATH, (sidecar) => sidecar.update('s1', { x_drey_places: null }));
      await suggestions.accept(['s1'], KEY);
      expect(view.state.doc.toString()).toBe(BUFFER.replace('One goal', 'One aim'));
      expect(toast).toHaveBeenCalledExactlyOnceWith({ text: expect.stringContaining('not accepted'), kind: 'error' });
      expect(inFile().get('s1')?.x_drey_outcome).toBe('accepted');
    });

    it('with another text by now is not accepted at all until he has seen it', async () => {
      bridge.elsewhere(PATH, (sidecar) => sidecar.add(proposal('s1')));
      await svc.latest(KEY);
      TestBed.tick();
      bridge.elsewhere(PATH, (sidecar) => sidecar.update('s1', { x_drey_proposed: 'No owners' }));
      await suggestions.accept(['s1'], KEY);
      expect([view.state.doc.toString(), inFile().get('s1')?.resolved]).toEqual([BUFFER, false]);
      await suggestions.accept(['s1'], KEY);
      expect(view.state.doc.toString()).toBe(BUFFER.replace('Two owners', 'No owners'));
    });

    it('does not hold back the others of Accept all', async () => {
      bridge.elsewhere(PATH, (sidecar) => {
        sidecar.add(proposal('s1'));
        sidecar.add(proposal('s0', { line: 3, end_line: 3, end_column: 8, selected_text: 'One goal', x_drey_proposed: 'One aim' }));
      });
      await svc.latest(KEY);
      bridge.elsewhere(PATH, (sidecar) => sidecar.update('s1', { x_drey_proposed: 'No owners' }));
      expect(await suggestions.acceptOpen('v1', PATH)).toEqual({ accepted: 1, comments: 0 });
      expect(view.state.doc.toString()).toBe(BUFFER.replace('One goal', 'One aim'));
      expect(toast).toHaveBeenCalledTimes(1);
    });
  });

  it('an accepted change whose decision could not be written is never put in twice, and the bar says that it waits', async () => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.add(proposal('s1')));
    await svc.latest(KEY);
    bridge.failure = new Error('EPERM');
    await suggestions.accept(['s1'], KEY);
    const accepted = BUFFER.replace('Two owners', 'Three owners');
    expect(view.state.doc.toString()).toBe(accepted);
    expect(svc.writeFailed(KEY)).toBe(true);
    // The file still calls it open; here it is decided, after a new read too.
    await suggestions.accept(['s1'], KEY);
    expect(await suggestions.acceptOpen('v1', PATH)).toEqual({ accepted: 0, comments: 0 });
    expect(view.state.doc.toString()).toBe(accepted);
    bridge.failure = null;
    await TestBed.inject(CommentOutbox).flush(KEY);
    expect(inFile().get('s1')?.x_drey_outcome).toBe('accepted');
    expect(svc.writeFailed(KEY)).toBe(false);
  });

  describe('a text proposed for a note that is open in no tab', () => {
    const propose = (path: string, after: string) => suggestions.suggest({ vaultId: 'v1', path, after, author: 'Pia', why: 'Shorter.' });

    it('waits as a change in its comments file', async () => {
      bridge.notes.set('other.md', 'One goal.\r\n\r\nTwo owners.\r\n');
      expect(await propose('other.md', 'One goal.\n\nThree owners.\n')).toEqual({ places: 1, refused: null });
      const all: MrsfComment[] = [];
      bridge.elsewhere('other.md', (sidecar) => all.push(...sidecar.comments()));
      expect(all.map((c) => [c.author, c.text, c.resolved])).toEqual([['Pia', 'Shorter.', false]]);
    });

    it('holds a picture of the web as a link, and no diagram that loads one', async () => {
      bridge.notes.set('other.md', 'One goal.\n');
      expect((await propose('other.md', 'One goal.\n\n![a](https://x.example/a.png)\n')).places).toBe(1);
      let proposed = '';
      bridge.elsewhere('other.md', (sidecar) => (proposed = JSON.stringify(sidecar.comments())));
      expect(proposed).toContain('[a](https://x.example/a.png)');
      expect(proposed).not.toContain('![a]');
      const { places, refused } = await propose('other.md', 'One goal.\n\n```mermaid\nflowchart LR\nA@{ img: "https://x.example/a.png" }\n```\n');
      expect([places, refused?.words]).toEqual([0, 'The change to other.md would load something from the web. It was not proposed.']);
    });

    it.each([
      ['a note that is gone', 'gone.md', () => undefined],
      ['a file that carries no comments', 'list.txt', () => bridge.notes.set('list.txt', 'a')],
      ['a comments file that cannot be read', 'broken.md', () => void (bridge.notes.set('broken.md', 'a'), bridge.files.set('broken.md', 'mrsf_version: [')) ],
    ])('is refused in words for %s', async (_case, path, prepare) => {
      prepare();
      const { places, refused } = await propose(path, 'b');
      expect(places).toBe(0);
      expect(refused?.words).toContain(path);
    });

    it('is refused in words for an open note whose comments file cannot be read', async () => {
      bridge.files.set(PATH, 'mrsf_version: [');
      expect((await propose(PATH, 'b')).refused?.words).toContain(PATH);
    });
  });

  describe('what a send leaves marked', () => {
    let requests: CommentReviseRequest[];
    let answer: (result: { text: string; author: string } | null) => void;

    beforeEach(() => {
      requests = [];
      TestBed.inject(CommentRevisers).register('assistant', (request): CommentAnswer => {
        requests.push(request);
        return { done: new Promise((resolve) => (answer = resolve)), cancel: () => answer(null) };
      });
    });

    const rejectedAndSent = async (): Promise<{ sending: Promise<void>; id: string }> => {
      bridge.elsewhere(PATH, (sidecar) => sidecar.add(proposal('s1', { resolved: true, x_drey_outcome: 'rejected' })));
      await svc.latest(KEY);
      const id = await write('Why?');
      const sending = svc.sendAll(KEY);
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]!.send?.rejected).toHaveLength(1);
      return { sending, id };
    };

    it.each(['the model failed', 'he stopped it'])('%s: the rejected change and the message go with the next send', async (how) => {
      const { sending } = await rejectedAndSent();
      if (how === 'he stopped it') {
        svc.stopSend(KEY);
      } else {
        answer(null);
      }
      await sending;
      expect([...inFile().values()].map((c) => c.x_drey_handed)).toEqual([undefined, undefined]);
      void svc.sendAll(KEY);
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]!.send?.rejected).toHaveLength(1);
    });

    it('a reply he writes himself while she works is no answer of hers', async () => {
      const { sending, id } = await rejectedAndSent();
      await svc.reply(id, 'I mean the owners.');
      answer(null);
      await sending;
      expect(svc.isUnanswered(id, KEY)).toBe(true);
      expect(svc.unsentCount(KEY)).toBe(2);
    });
  });
});
