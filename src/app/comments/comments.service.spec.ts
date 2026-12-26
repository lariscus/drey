import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { reviewMarksField, type ReviewMarksState } from '@markdown-surface/review-marks';
import type { CommentAnswer, CommentReviseRequest } from '../../../shared/plugin-api/renderer';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';
import { CommentRevisers } from './comment-revisers.service';
import { CommentsService } from './comments.service';
import { ReviewBridge } from './review-bridge.fixture';
import { ReviewDoc } from './review-doc';

type AnswerResult = { text: string; author: string } | null;

/** req-849 (reverses req-699): he comments and replies as much as he likes; *Send to Pia* sends what she has not had, in one turn. */
describe('CommentsService — his comments go to Pia on his word (req-849)', () => {
  const KEY = 'v1::concepts/csv.md';
  const PATH = 'concepts/csv.md';
  const BUFFER = '# CSV\n\nQuotes only where a field holds the separator.\n\nLines end in CRLF.\n';
  const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER };

  let bridge: ReviewBridge;
  let requests: CommentReviseRequest[];
  let settleAnswer: (result: AnswerResult) => void;
  let cancel: ReturnType<typeof vi.fn<() => void>>;
  let svc: CommentsService;
  let revisers: CommentRevisers;

  const reviser = (request: CommentReviseRequest): CommentAnswer => {
    requests.push(request);
    return { done: new Promise<AnswerResult>((resolve) => (settleAnswer = resolve)), cancel };
  };

  /** A comment of the owner's on `word`; returns its id. */
  async function thread(text = 'Always quote?', word = 'Quotes'): Promise<string> {
    await svc.load(KEY);
    const from = BUFFER.indexOf(word);
    svc.draft.set({ key: KEY, from, to: from + word.length, text: word });
    await svc.submitDraft(text);
    return svc.activeId() ?? '';
  }

  const messagesOf = (id: string): { author: string; text: string }[] => {
    const found = ReviewDoc.read(PATH, bridge.files.get(PATH) ?? null, BUFFER).threads().find((t) => t.root.id === id);
    return found === undefined ? [] : [found.root, ...found.replies].map((m) => ({ author: m.author, text: m.text }));
  };
  /** Pia answers in thread `id` through the comment tools: the main process writes the sidecar while the turn runs. */
  const answerInFile = (id: string, text: string): void => {
    bridge.elsewhere(PATH, (sidecar) => sidecar.add({ id: `pia-${id}`, author: 'Pia', timestamp: '2026-12-22T10:00:00Z', text, resolved: false, reply_to: id }));
  };

  beforeEach(async () => {
    bridge = new ReviewBridge('Robert');
    requests = [];
    cancel = vi.fn<() => void>();
    (window as unknown as { dreyApi: unknown }).dreyApi = bridge.api;
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: signal([doc]), docFor: (key: string) => (key === KEY ? doc : null) } },
        { provide: LogService, useValue: { record: vi.fn() } },
      ],
    });
    svc = TestBed.inject(CommentsService);
    revisers = TestBed.inject(CommentRevisers);
  });

  afterEach(() => {
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
  });

  it('a comment and a reply only write — nothing is sent, and both count as not sent', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    await svc.reply(id, 'Only where needed.');
    const other = await thread('CRLF on every system?', 'Lines');
    await new Promise((resolve) => setTimeout(resolve));
    expect(requests).toEqual([]);
    expect(svc.unsentCount(KEY)).toBe(3);
    expect(svc.isUnsent(id, KEY)).toBe(true);
    expect(svc.isUnsent(other, KEY)).toBe(true);
    expect(svc.isAnswering(id)).toBe(false);
  });

  it('Send hands over every thread with his unsent messages in one request, marks them sent once answered, and says so on the cards', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    await svc.reply(id, 'Only where needed.');
    const other = await thread('CRLF on every system?', 'Lines');
    const sending = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    expect(requests[0]).toMatchObject({ vaultId: 'v1', path: PATH, send: { threadIds: [id, other], rejected: [] } });
    expect(requests[0]!.threads.map((t) => t.id)).toEqual([id, other]);
    expect(requests[0]!.threads[0]!.messages.map((m) => m.text)).toEqual(['Always quote?', 'Only where needed.']);
    expect(svc.isSending(KEY)).toBe(true);
    expect(svc.isAnswering(id)).toBe(true);
    expect(svc.isAnswering(other)).toBe(true);
    await vi.waitFor(() => expect(svc.unsentCount(KEY)).toBe(0));
    // Nothing is marked in the file while nobody answered: an app that stops now sends them again.
    expect(bridge.files.get(PATH)).not.toContain('x_drey_handed');

    answerInFile(id, 'Agreed.');
    answerInFile(other, 'Yes, CRLF.');
    settleAnswer({ text: 'I answered in both threads.', author: 'Pia' });
    await sending;
    expect(svc.isSending(KEY)).toBe(false);
    expect(svc.isAnswering(id)).toBe(false);
    expect(messagesOf(id).map((m) => m.text)).toEqual(['Always quote?', 'Only where needed.', 'Agreed.']);
    expect(svc.unsentCount(KEY)).toBe(0);
    expect(bridge.files.get(PATH)).toContain('x_drey_handed: true');
  });

  it('a message written while she answers waits for the next send', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    const sending = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    const later = await thread('CRLF on every system?', 'Lines');
    await svc.sendAll(KEY);
    expect(requests).toHaveLength(1);
    answerInFile(id, 'Agreed.');
    settleAnswer({ text: '', author: 'Pia' });
    await sending;
    expect(svc.unsentOf(KEY).map((t) => t.threadId)).toEqual([later]);
  });

  it('a model without tools: its words go into the first thread that got nothing; the others say so and count as not sent', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    const other = await thread('CRLF on every system?', 'Lines');
    const sending = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    settleAnswer({ text: 'Quote only where needed.', author: 'Pia' });
    await sending;

    expect(messagesOf(id).at(-1)).toEqual({ author: 'Pia', text: 'Quote only where needed.' });
    expect(svc.isUnanswered(id)).toBe(false);
    expect(svc.isUnanswered(other)).toBe(true);
    expect(svc.unsentOf(KEY).map((t) => t.threadId)).toEqual([other]);
  });

  it('a failed send says so on every card and leaves its messages not sent', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    const sending = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    settleAnswer(null);
    await sending;
    expect(svc.isUnanswered(id)).toBe(true);
    expect(svc.unsentCount(KEY)).toBe(1);
    expect(messagesOf(id)).toHaveLength(1);
  });

  it('Stop cancels the send, leaves no failure line, and its messages count as not sent', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    const sending = svc.sendAll(KEY);
    await vi.waitFor(() => expect(svc.isSending(KEY)).toBe(true));
    svc.stopSend(KEY);
    expect(cancel).toHaveBeenCalledOnce();
    settleAnswer(null);
    await sending;
    expect(svc.isSending(KEY)).toBe(false);
    expect(svc.isUnanswered(id)).toBe(false);
    expect(svc.unsentCount(KEY)).toBe(1);
  });

  it('nobody answers, or the reviser does not take it: nothing is sent and nothing marked', async () => {
    const id = await thread();
    await svc.sendAll(KEY);
    expect(svc.isUnsent(id, KEY)).toBe(true);
    expect(svc.canSend()).toBe(false);

    revisers.register('assistant', (request) => {
      requests.push(request);
    });
    await svc.sendAll(KEY);
    expect(requests).toHaveLength(1);
    expect(svc.isSending(KEY)).toBe(false);
    expect(svc.isUnsent(id, KEY)).toBe(true);
  });

  it('carries the changes he rejected since the last send, once', async () => {
    revisers.register('assistant', reviser);
    const id = await thread();
    const review = svc.current()!;
    review.suggestChange(BUFFER, BUFFER.replace('Quotes only', 'Quotes always'), 'Pia');
    const change = review.threads().find((t) => t.root.type === 'suggestion')!;
    review.settle(change.root.id, 'rejected');
    await svc.persist(KEY);

    const first = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]!.send?.rejected).toHaveLength(1);
    answerInFile(id, 'Ok.');
    settleAnswer({ text: '', author: 'Pia' });
    await first;

    await svc.reply(id, 'And now?');
    const second = svc.sendAll(KEY);
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]!.send?.rejected).toEqual([]);
    expect(requests[1]!.send?.threadIds).toEqual([id]);
    settleAnswer(null);
    await second;
  });
});

/** req-831: what the views are told — the hovered card, the settled threads shown, the machine's markup — and the lane. */
describe('CommentsService — the lane and the text (req-831)', () => {
  const KEY = 'v1::concepts/chestnut.md';
  const PATH = 'concepts/chestnut.md';
  const OTHER = 'v1::concepts/keys.md';
  const BUFFER = '# Goal\n\nChestnut lends the hazelnut for a limited time.\n\n## Keys\n\nA visit runs on a key.\n';
  const doc = { key: KEY, vaultId: 'v1', path: PATH, kind: 'text', existsOnDisk: true, bufferContent: BUFFER, savedContent: BUFFER, viewMode: 'live' };
  const other = { ...doc, key: OTHER, path: 'concepts/keys.md' };
  const side = { from: BUFFER.indexOf('for a limited time'), to: BUFFER.indexOf('for a limited time') + 19 };

  let bridge: ReviewBridge;
  let docs: ReturnType<typeof signal<(typeof doc | typeof other)[]>>;
  let svc: CommentsService;
  let prefs: EditorPrefsService;
  let view: EditorView;
  let host: HTMLElement;

  const marks = (): ReviewMarksState => view.state.field(reviewMarksField);
  const tick = (): void => TestBed.inject(ApplicationRef).tick();

  /** A comment of the owner's on the passage; returns its id. */
  async function comment(text = 'A comment', key = KEY): Promise<string> {
    await svc.load(key);
    svc.draft.set({ key, ...side, text: 'for a limited time' });
    await svc.submitDraft(text);
    return svc.activeId() ?? '';
  }

  beforeEach(async () => {
    bridge = new ReviewBridge('Robert');
    docs = signal([doc, other]);
    (window as unknown as { dreyApi: unknown }).dreyApi = bridge.api;
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorService, useValue: { activePath: signal(KEY), openDocs: docs, docFor: (key: string) => docs().find((open) => open.key === key) ?? null } },
        { provide: LogService, useValue: { record: vi.fn() } },
      ],
    });
    svc = TestBed.inject(CommentsService);
    prefs = TestBed.inject(EditorPrefsService);
    host = document.createElement('div');
    document.body.appendChild(host);
    view = new EditorView({ state: EditorState.create({ doc: BUFFER, extensions: reviewMarksField }), parent: host });
    svc.attach(view, () => KEY);
    await svc.load(KEY);
    tick();
  });

  afterEach(() => {
    view.destroy();
    host.remove();
    delete (window as unknown as { dreyApi?: unknown }).dreyApi;
    prefs.setReviewMarkup('simple');
  });

  it('a look for waiting changes reads the note’s own surface when it fires, and stops when no surface shows it', async () => {
    const review = svc.loadedFor(KEY)!;
    vi.spyOn(review, 'hasWaiting', 'get').mockReturnValue(true);
    const recheck = vi.spyOn(review, 'recheck').mockReturnValue(false);
    vi.useFakeTimers();
    try {
      let shown = KEY;
      const second = new EditorView({ state: EditorState.create({ doc: 'Another note.\n', extensions: reviewMarksField }), parent: host });
      const detach = svc.attach(second, () => shown);
      svc.onMapped(second);
      // The second surface switches to another note before the look fires: the note's own text is read, not that one.
      shown = OTHER;
      vi.advanceTimersByTime(300);
      expect(recheck).toHaveBeenCalledWith(BUFFER);
      recheck.mockClear();
      shown = KEY;
      svc.onMapped(second);
      detach();
      second.destroy();
      svc.attach(view, () => OTHER);
      vi.advanceTimersByTime(300);
      expect(recheck).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('pushes the marks with the machine’s markup, and a change of it reaches the view', () => {
    expect(marks().markup).toBe('simple');
    prefs.setReviewMarkup('all');
    tick();
    expect(marks().markup).toBe('all');
    prefs.setReviewMarkup('hidden');
    tick();
    expect(marks().markup).toBe('hidden');
  });

  it('Source is plain source: there a change shows as it stands, whatever the machine’s markup (req-361)', () => {
    prefs.setReviewMarkup('hidden');
    tick();
    expect(marks().markup).toBe('hidden');
    docs.set([{ ...doc, viewMode: 'source' }, other]);
    tick();
    expect(marks().markup).toBe('all');
    docs.set([doc, other]);
    tick();
    expect(marks().markup).toBe('hidden');
  });

  it('the card under the pointer is marked beside the active one, which stays as it is, until the pointer leaves', async () => {
    const first = await comment('First');
    const second = await comment('Second');
    svc.activate(first);
    expect(marks().active).toBe(first);
    svc.hover(KEY, second);
    tick();
    expect(marks()).toMatchObject({ active: first, hovered: second });
    // The pointer on a card of another note marks nothing here.
    svc.hover(OTHER, second);
    tick();
    expect(marks()).toMatchObject({ active: first, hovered: null });
    svc.hover(KEY, null);
    tick();
    expect(marks()).toMatchObject({ active: first, hovered: null });
    svc.activate(null);
    expect(marks().active).toBeNull();
  });

  it('a settled thread is told to the views only while Show resolved is on, as a mark that draws nothing', async () => {
    const id = await comment();
    expect(marks().marks).toEqual([expect.objectContaining({ id, kind: 'comment', tracked: true })]);
    await svc.setResolved(id, true);
    expect(marks().marks).toEqual([]);
    svc.showResolved.set(true);
    tick();
    expect(marks().marks).toEqual([expect.objectContaining({ id, kind: 'comment', settled: true })]);
    svc.showResolved.set(false);
    tick();
    expect(marks().marks).toEqual([]);
  });

  it('*Reply* opens the field of its thread; settling or deleting the thread closes it', async () => {
    const id = await comment();
    svc.requestReply(id);
    expect(svc.replyFor()).toBe(id);
    expect(svc.activeId()).toBe(id);
    svc.closeReply('another');
    expect(svc.replyFor()).toBe(id);
    await svc.setResolved(id, true);
    expect(svc.replyFor()).toBeNull();
    const again = await comment('Again');
    svc.requestReply(again);
    await svc.remove(again);
    expect(svc.replyFor()).toBeNull();
  });

  it('settles a thread of a side note in its own note', async () => {
    const id = await comment('Over there', OTHER);
    expect(bridge.written).toContain('concepts/keys.md');
    await svc.setResolved(id, true, OTHER);
    expect(svc.loadedFor(OTHER)!.threads().find((t) => t.root.id === id)!.root.resolved).toBe(true);
    expect(svc.isAnswering(id, OTHER)).toBe(false);
  });
});
