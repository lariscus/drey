import { describe, expect, it, vi } from 'vitest';
import type { CommentReviseRequest } from '../../../shared/plugin-api/renderer';
import type { AskRequest, AssistantOutcome } from '../shared/ask';
import { createThreadAnswers, type ThreadAnswerPorts } from './thread-answer';

const THREAD = {
  id: 'c1',
  quote: 'Quotes only where a field holds the separator.',
  line: 11,
  detached: false,
  messages: [
    { author: 'Pia', timestamp: '', text: 'Always quote?' },
    { author: 'Robert', timestamp: '', text: 'No, only where needed.' },
  ],
};
const REQUEST: CommentReviseRequest = { vaultId: 'v1', path: 'concepts/csv.md', threads: [THREAD], send: { threadIds: ['c1'], rejected: [] } };

interface Harness {
  readonly ports: ThreadAnswerPorts;
  readonly asked: { request: AskRequest; taskId: string }[];
  readonly landed: string[];
  readonly cancelled: string[];
  readonly suggested: { vaultId: string | null; path: string; after: string }[];
  /** Settles the running ask. */
  answer(outcome: AssistantOutcome, chatPath?: string): void;
  fail(): void;
}

function harness(over: Partial<ThreadAnswerPorts> = {}): Harness {
  const asked: Harness['asked'] = [];
  const landed: string[] = [];
  const cancelled: string[] = [];
  const suggested: Harness['suggested'] = [];
  const waiting: { resolve(value: { chatPath: string; outcome: AssistantOutcome }): void; reject(error: Error): void }[] = [];
  let ids = 0;
  const ports: ThreadAnswerPorts = {
    llmEnabled: () => true,
    noteDoc: (path, vaultId) => ({ path, body: '# CSV\n', vaultId: vaultId ?? 'the-active-tab' }),
    listChats: () =>
      Promise.resolve([
        { path: 'chats/general.md', title: 'General', updated: null, note: null },
        { path: 'chats/csv-new.md', title: 'CSV', updated: null, note: 'v1::concepts/csv.md' },
        { path: 'chats/csv-old.md', title: 'CSV', updated: null, note: 'v1::concepts/csv.md' },
      ]),
    ask: (request, taskId) => {
      asked.push({ request, taskId });
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    cancel: (taskId) => {
      cancelled.push(taskId);
      return Promise.resolve(true);
    },
    suggestChange: (request) => {
      suggested.push(request);
      return Promise.resolve({ places: 1, refused: null });
    },
    question: (count) => `Sent ${count}`,
    author: () => 'Pia',
    landed: (chatPath) => landed.push(chatPath),
    newId: () => `task-${++ids}`,
    ...over,
  };
  return {
    ports,
    asked,
    landed,
    cancelled,
    suggested,
    answer: (outcome, chatPath = 'chats/csv-new.md') => waiting.shift()?.resolve({ chatPath, outcome }),
    fail: () => waiting.shift()?.reject(new Error('boom')),
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe('the answer to his comments, sent (req-849; req-699 until then)', () => {
  it('writes nothing into a thread that main held back: the conversation read a Private folder and he did not agree', async () => {
    const h = harness({ ask: () => Promise.resolve({ chatPath: 'chats/csv-new.md', outcome: { kind: 'answer', text: 'From Private.' }, held: true }) });
    await expect(createThreadAnswers(h.ports)(REQUEST)!.done).resolves.toEqual({ text: '', author: 'Pia' });
    expect(h.suggested).toEqual([]);
  });

  it('asks in the note’s newest chat with the note attached, the thread as the reply block, and no way out of the note', async () => {
    const h = harness();
    const answer = createThreadAnswers(h.ports)(REQUEST);
    await settle();
    expect(h.asked).toHaveLength(1);
    const { request, taskId } = h.asked[0]!;
    expect(taskId).toBe('task-1');
    expect(request).toMatchObject({
      question: 'Sent 1',
      note: { path: 'concepts/csv.md', body: '# CSV\n', vaultId: 'v1' },
      chatPath: 'chats/csv-new.md',
      noteKey: 'v1::concepts/csv.md',
      web: false,
      extraFiles: [],
      images: [],
    });
    expect(request.reply).toContain('[thread c1] line 11');
    expect(request.reply).toContain('Robert: No, only where needed.');
    expect(request).not.toHaveProperty('crew');
    h.answer({ kind: 'answer', text: 'Agreed, changed.' });
    expect(await answer?.done).toEqual({ text: 'Agreed, changed.', author: 'Pia' });
    expect(h.landed).toEqual(['chats/csv-new.md']);
  });

  it('req-849: one turn carries every thread he sent, in the order given', async () => {
    const h = harness();
    const second = { ...THREAD, id: 'c2', quote: 'Lines end in CRLF.', line: 13, messages: [{ author: 'Robert', timestamp: '', text: 'On every system?' }] };
    createThreadAnswers(h.ports)({ ...REQUEST, threads: [THREAD, second], send: { threadIds: ['c1', 'c2'], rejected: [] } });
    await settle();
    expect(h.asked).toHaveLength(1);
    expect(h.asked[0]!.request.question).toBe('Sent 2');
    expect(h.asked[0]!.request.reply).toContain('[thread c1] line 11');
    expect(h.asked[0]!.request.reply).toContain('[thread c2] line 13');
  });

  it('starts a chat bound to the note when it has none', async () => {
    const h = harness({ listChats: () => Promise.resolve([]) });
    createThreadAnswers(h.ports)(REQUEST);
    await settle();
    expect(h.asked[0]?.request).toMatchObject({ chatPath: null, noteKey: 'v1::concepts/csv.md' });
  });

  it('takes nothing while the model is off, or for a thread it was not given', () => {
    expect(createThreadAnswers(harness({ llmEnabled: () => false }).ports)(REQUEST)).toBeUndefined();
    expect(createThreadAnswers(harness().ports)({ ...REQUEST, send: { threadIds: ['other'], rejected: [] } })).toBeUndefined();
  });

  it('answers one reply after the other', async () => {
    const h = harness();
    const answers = createThreadAnswers(h.ports);
    const first = answers(REQUEST);
    const second = answers(REQUEST);
    await settle();
    expect(h.asked).toHaveLength(1);
    h.answer({ kind: 'answer', text: 'One.' });
    await first?.done;
    await settle();
    expect(h.asked).toHaveLength(2);
    h.answer({ kind: 'answer', text: 'Two.' });
    expect((await second?.done)?.text).toBe('Two.');
  });

  it('resolves to null when the call fails, and the next reply is still answered', async () => {
    const h = harness();
    const answers = createThreadAnswers(h.ports);
    const failed = answers(REQUEST);
    await settle();
    h.fail();
    expect(await failed?.done).toBeNull();
    const next = answers(REQUEST);
    await settle();
    h.answer({ kind: 'answer', text: 'Ok.' });
    expect((await next?.done)?.text).toBe('Ok.');
  });

  it('Stop cancels the running call; a reply stopped while it waits is never asked', async () => {
    const h = harness();
    const answers = createThreadAnswers(h.ports);
    const running = answers(REQUEST);
    const queued = answers(REQUEST);
    await settle();
    queued?.cancel();
    running?.cancel();
    expect(h.cancelled).toEqual(['task-1']);
    h.fail();
    expect(await running?.done).toBeNull();
    expect(await queued?.done).toBeNull();
    expect(h.asked).toHaveLength(1);
  });

  it('a whole-document reply of a model without tools becomes tracked changes, its summary the answer', async () => {
    const h = harness();
    const answer = createThreadAnswers(h.ports)(REQUEST);
    await settle();
    h.answer({ kind: 'edit', previewStyle: 'document', before: '# CSV\n', after: '# CSV\n\nQuoted.\n', summary: 'Quoted where needed.' });
    expect(await answer?.done).toEqual({ text: 'Quoted where needed.', author: 'Pia' });
    expect(h.suggested).toEqual([{ vaultId: 'v1', path: 'concepts/csv.md', after: '# CSV\n\nQuoted.\n' }]);
  });

  it('D-284: a change the store refused is said in the answer, under its summary', async () => {
    const words = 'Nothing was proposed for concepts/csv.md: that passage carries an open change by UX review.';
    const h = harness({ suggestChange: () => Promise.resolve({ places: 0, refused: { reason: 'author', author: 'UX review', passage: 'CSV', words } }) });
    const answer = createThreadAnswers(h.ports)(REQUEST);
    await settle();
    h.answer({ kind: 'edit', previewStyle: 'document', before: '# CSV\n', after: '# CSV\n\nQuoted.\n', summary: 'Quoted where needed.' });
    expect(await answer?.done).toEqual({ text: `Quoted where needed.\n\n${words}`, author: 'Pia' });
  });

  it('gives up quietly when the note’s tab is gone', async () => {
    const h = harness({ noteDoc: () => null });
    expect(await createThreadAnswers(h.ports)(REQUEST)?.done).toBeNull();
    expect(h.asked).toHaveLength(0);
  });

  it("D-314's review (L2): an answer whose later steps failed stands in the thread, and the failure is said apart", async () => {
    const said: string[] = [];
    const h = harness({
      ask: () => Promise.resolve({ chatPath: 'chats/csv-new.md', outcome: { kind: 'answer', text: 'Only where needed.' }, afterWrite: [{ step: 'manifest', reason: 'disk full' }] }),
      afterWrite: (failed) => void said.push(failed.map((one) => one.reason).join()),
    });
    expect(await createThreadAnswers(h.ports)(REQUEST)!.done).toEqual({ text: 'Only where needed.', author: 'Pia' });
    expect(said).toEqual(['disk full']);
  });

  it('never rejects', async () => {
    const h = harness({ listChats: vi.fn().mockRejectedValue(new Error('no list')) });
    expect(await createThreadAnswers(h.ports)(REQUEST)?.done).toBeNull();
  });
});
