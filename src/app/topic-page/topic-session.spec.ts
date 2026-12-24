import type { TopicPage, TopicState } from '../../../shared/ipc-api';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { TopicSession, type TopicCalls } from './topic-session';

const task = (text: string, line = 1): SdkTaskRecord =>
  ({ vaultId: 'v', path: 'Garden.md', line, text, kind: 'checkbox', done: false, due: null, priority: null }) as unknown as SdkTaskRecord;
const state = (mark: string, tasks: readonly SdkTaskRecord[] | null): TopicState => ({ marks: { 'v::Garden.md': mark }, tasks });
const pageOf = (now: TopicState): TopicPage => ({ ...now, notes: 1, months: [{ month: '2026-12', count: 1 }], entries: [], byMonth: false, unread: [] });

/** A session over notes the test changes (`now`), with the field's words in `drafts`. */
function open(now: TopicState, calls: Partial<TopicCalls> = {}) {
  const notes = { now };
  const words = new Map<string, string>();
  const api: TopicCalls = {
    topicPage: vi.fn(async () => pageOf(notes.now)),
    topicState: vi.fn(async () => notes.now),
    topicMonth: vi.fn(async () => []),
    topicWrite: vi.fn(async () => null),
    topicSetDone: vi.fn(async () => null),
    ...calls,
  };
  const drafts = { get: (topic: string) => words.get(topic) ?? '', set: (topic: string, text: string) => Boolean(words.set(topic, text)) };
  return { notes, api, drafts, session: new TopicSession('garden', api, drafts) };
}

describe('writing on a topic', () => {
  it.each([
    ['the note could not be written', async () => 'The disk is full'],
    ['the call failed', async () => Promise.reject(new Error('The disk is full'))],
  ])('keeps the words and says why when %s', async (_case, topicWrite) => {
    const { session, drafts } = open(state('a', []), { topicWrite });
    drafts.set('garden', 'Larch planks');
    await session.write('Larch planks');
    expect(drafts.get('garden')).toBe('Larch planks');
    expect(session.problem()).toBe('The disk is full');
    expect(session.written()).toBe(0);
    expect(session.saving()).toBe(false);
  });

  it('gives the words up once the note has them, and saves them once', async () => {
    const { session, drafts, api } = open(state('a', []));
    drafts.set('garden', 'Larch planks');
    await Promise.all([session.write('Larch planks'), session.write('Larch planks')]);
    expect(api.topicWrite).toHaveBeenCalledTimes(1);
    expect(api.topicWrite).toHaveBeenCalledWith('garden', 'Larch planks');
    expect(drafts.get('garden')).toBe('');
    expect(session.written()).toBe(1);
  });
});

describe('the tasks after writing', () => {
  it('keep the done one in its place until the page is opened again', async () => {
    const { session, notes } = open(state('a', [task('one'), task('two', 2)]));
    await session.load();
    await session.setDone(session.tasks()[0]!, true);
    notes.now = state('b', [task('two', 2), task('three', 3)]);
    await session.write('Larch planks');
    expect(session.tasks().map((row) => [row.task.text, row.done])).toEqual([['one', true], ['two', false], ['three', false]]);
    await session.load();
    expect(session.tasks().map((row) => row.task.text)).toEqual(['two', 'three']);
  });
});

describe('the notes change while the page is open', () => {
  it('leaves the page as it is and says so, until it is read again', async () => {
    const { session, notes, api } = open(state('a', []));
    await session.load();
    const shown = session.page();
    notes.now = state('b', []);
    await session.compare();
    expect(session.outdated()).toBe(true);
    expect(session.page()).toBe(shown);
    await session.comeBack();
    expect(session.outdated()).toBe(false);
    expect(api.topicPage).toHaveBeenCalledTimes(2);
  });

  it('fills a page that has shown nothing yet by itself', async () => {
    const pages = [{ ...pageOf(state('a', [])), months: [] }, pageOf(state('b', []))];
    const { session, notes } = open(state('a', []), { topicPage: async () => pages.shift()! });
    await session.load();
    notes.now = state('b', []);
    await session.compare();
    expect(session.page()?.months).toHaveLength(1);
    expect(session.outdated()).toBe(false);
  });

  it('strikes a task done elsewhere through in its place', async () => {
    const { session, notes } = open(state('a', [task('one'), task('two', 2)]));
    await session.load();
    notes.now = state('a', [task('two', 2)]);
    await session.compare();
    expect(session.outdated()).toBe(false);
    expect(session.tasks().map((row) => [row.task.text, row.done])).toEqual([['one', true], ['two', false]]);
  });

  it('does not take his own tick back while the index is behind', async () => {
    const { session } = open(state('a', [task('one')]));
    await session.load();
    expect(await session.setDone(session.tasks()[0]!, true)).toBeNull();
    await session.compare();
    expect(session.tasks()[0]!.done).toBe(true);
    expect(session.openTasks()).toBe(0);
  });

  it('leaves the task open when its note could not be changed', async () => {
    const { session } = open(state('a', [task('one')]), { topicSetDone: async () => 'The note changed' });
    await session.load();
    expect(await session.setDone(session.tasks()[0]!, true)).toBe('The note changed');
    expect(session.tasks()[0]).toMatchObject({ done: false, busy: false });
  });

  it('shows the last of two overlapping readings', async () => {
    const waiting: ((page: TopicPage) => void)[] = [];
    const { session } = open(state('a', []), { topicPage: () => new Promise((resolve) => waiting.push(resolve)) });
    const both = [session.load(), session.load()];
    waiting[1]!(pageOf(state('new', [])));
    waiting[0]!(pageOf(state('old', [])));
    await Promise.all(both);
    expect(session.page()?.marks['v::Garden.md']).toBe('new');
  });
});
