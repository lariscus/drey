import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AbilityNewsList, AbilityNewsSaid } from '../../../shared/plugin-api';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import { parseChatNote } from '../shared/chat-note';
import { newsSaid } from '../../../shared/conversation';
import type { NewsTold } from '../shared/news';
import { NewsBooks } from './news-books';
import { PluginNews, TOGETHER_MS, TYPING_MS } from './plugin-news';

const NOW = new Date(2026, 11, 28, 9, 0, 0);
const item = (id: string, more: Partial<AbilityNewsSaid> = {}): AbilityNewsSaid => ({ id, why: 'waits', key: 'plan', text: `Plan ${id} is ready.`, private: false, foreign: [], ...more });
const chat = (updated: string, more = ''): string => `---\nkind: chat\nupdated: ${updated}\n${more}---\n\n## User\n\nHi.\n\n## Assistant\n\nHello.\n`;
const TODAY = 'chats/2026/12/2026-12-28-hello.md';

beforeEach(() => vi.useFakeTimers({ now: NOW }));
afterEach(() => vi.useRealTimers());

function setUp(notes: Record<string, string> = {}, config = new Map<string, unknown>()) {
  const files = new Map(Object.entries(notes));
  const lists: Record<string, AbilityNewsList['news']> = {};
  const says = { enabled: true, speaksUp: true, workspace: 'w1' as string | null, vault: 'v1', switchTo: null as string | null, defaultMay: true, cloud: [] as string[], turnsCloud: false, failing: false };
  const reads: unknown[] = [];
  const told: NewsTold[] = [];
  const log: string[] = [];
  let running: Promise<unknown> | null = null;
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error('gone')),
    writeAnnounced: async (path, content) => {
      if (says.failing && content.includes('"news"')) {
        throw new Error('disk full');
      }
      files.set(path, content);
    },
    listMarkdownFiles: async () => [...files.keys()],
  });
  const start = () =>
    new PluginNews({
      enabled: () => says.enabled,
      speaksUp: () => says.speaksUp,
      abilities: { news: async ({ workspaceId, vaultIds, mayReadPrivate }) => {
        const all = workspaceId === 'w1' || (workspaceId === null && vaultIds[0] === 'v1') ? Object.entries(lists).map(([ability, news]) => ({ ability, news: news?.map((one) => ('unknown' in one || !one.private || mayReadPrivate ? one : { ...one, text: null, private: false, foreign: [] })) ?? null })) : [];
        says.vault = says.switchTo ?? says.vault;
        return all;
      }, outcome: async () => null, thing: async () => null },
      home: async () => ({ vaultId: says.vault, vaultIds: [says.vault], workspaceId: says.workspace }),
      store,
      newChat: () => ({ provider: 'openai-compat', model: 'm' }),
      turns: { mayReadPrivate: async (into) => (into === null ? says.defaultMay : !says.cloud.includes(into)), answering: () => running, between: async (into, write) => (says.turnsCloud ? void says.cloud.push(into) : undefined, write()), noteReads: async (into, read) => void reads.push([into, read]) },
      books: new NewsBooks({ get: async <T>(key: string) => structuredClone(config.get(key)) as T, set: async (key, value) => void config.set(key, structuredClone(value)) }),
      sentence: (why) => `Something ${why}.`,
      told: (one) => void told.push(one),
      answer: async () => ({ kind: 'ended' }),
      reportTitle: (title) => title,
      log: (line) => void log.push(line),
    });
  const news = start();
  const pass = async (one = news, ms = TOGETHER_MS): Promise<void> => {
    one.look();
    await vi.advanceTimersByTimeAsync(ms);
    await one.idle();
  };
  const turnsOf = (path: string) => parseChatNote(files.get(path) ?? '').turns;
  const lastOf = (path: string) => turnsOf(path).at(-1)!;
  /** An answer runs until the returned function is called. */
  const answer = (): (() => void) => {
    let end = (): void => undefined;
    running = new Promise<void>((resolve) => (end = () => ((running = null), resolve())));
    return end;
  };
  return { files, lists, says, reads, told, log, config, news, start, pass, turnsOf, lastOf, answer };
}

describe('Pia speaks by herself', () => {
  it('in the newest chat of the thing, else in the general one of today, each once', async () => {
    const own = 'chats/2026/12/2026-12-20-own.md';
    const w = setUp({
      [TODAY]: chat('2026-12-28T08:00:00'),
      'chats/2026/12/2026-12-28-note.md': chat('2026-12-28T08:30:00', 'note: "v1::a.md"\n'),
      'chats/2026/12/2026-12-28-other.md': chat('2026-12-28T08:40:00', 'about: "demo::9"\n'),
      'chats/2026/12/2026-12-27-old.md': chat('2026-12-28T08:50:00'),
      'chats/2026/12/2026-12-19-own.md': chat('2026-12-19T08:00:00', 'about: "demo::1"\n'),
      [own]: chat('2026-12-20T08:00:00', 'about: "demo::1"\n'),
    });
    w.lists['demo'] = [item('1'), item('2'), item('3', { why: 'broken', text: 'It stopped.' })];
    await w.pass();
    expect([w.lastOf(own).text, w.lastOf(own).meta]).toEqual(['Plan 1 is ready.', { news: [{ ability: 'demo', id: '1', why: 'waits' }] }]);
    expect([w.lastOf(TODAY).text, w.lastOf(TODAY).meta.news?.map(({ id, why }) => [id, why])]).toEqual(['Plan 2 is ready.\n\nIt stopped.', [['2', 'waits'], ['3', 'broken']]]);
    expect(w.told).toEqual([{ chat: own, day: false }, { chat: TODAY, day: true }]);
    expect(await w.news.unread()).toEqual([own, TODAY]);
    await w.pass();
    await w.pass(w.start()); // after a restart
    expect([w.turnsOf(own).length, w.turnsOf(TODAY).length, w.files.size]).toEqual([3, 3, 6]);
  });

  it('the answer he asked for in the chat he asked in, over a restart, and of nothing he did not ask for', async () => {
    const asked = 'chats/2026/12/2026-12-27-old.md';
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00'), [asked]: chat('2026-12-27T08:50:00'), 'chats/2026/12/2026-12-19-own.md': chat('2026-12-19T08:00:00', 'about: "demo::1"\n') });
    w.news.asked(asked, { ability: 'demo', reports: ['1'] });
    await w.news.idle();
    const answer = item('1', { why: 'done', key: 'answer', text: 'It was the index.' });
    w.lists['demo'] = [item('1', { why: 'broken', key: 'stop', text: 'It stopped.' }), item('2', { why: 'done' })];
    const again = w.start();
    await w.pass(again);
    w.lists['demo'] = [answer, item('2', { why: 'done' })];
    await w.pass(again);
    await w.pass(again);
    expect(w.turnsOf(asked).map(({ text }) => text)).toEqual(['Hi.', 'Hello.', 'It stopped.', 'It was the index.']);
    expect(w.lastOf(asked).meta.news).toEqual([{ ability: 'demo', id: '1', why: 'done' }]);
    expect([w.turnsOf(TODAY).length, w.turnsOf('chats/2026/12/2026-12-19-own.md').length]).toEqual([2, 2]);
    // Once it is off the list, nobody knows where he asked any more.
    w.lists['demo'] = [];
    await w.pass(again);
    expect((w.config.get('news') as { asked: unknown }).asked).toEqual({});
  });

  it('an answer that is there before Drey knows that he asked, and in the usual chat where his is gone', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.lists['demo'] = [item('1', { why: 'done', text: 'It was the index.' })];
    await w.pass();
    expect(w.turnsOf(TODAY)).toHaveLength(2);
    w.news.asked('chats/2026/12/gone.md', { ability: 'demo', reports: ['1'] });
    await w.news.idle();
    await vi.advanceTimersByTimeAsync(TOGETHER_MS);
    await w.news.idle();
    expect(w.lastOf(TODAY).text).toBe('It was the index.');
  });

  it('says only what he asked for while *Speaks by herself* is off, and the rest once it is on again', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.says.speaksUp = false;
    w.news.asked(TODAY, { ability: 'demo', reports: ['1'] });
    await w.news.idle();
    w.lists['demo'] = [item('1', { why: 'done', text: 'It was the index.' }), item('2')];
    await w.pass();
    expect(w.turnsOf(TODAY).slice(2).map(({ text }) => text)).toEqual(['It was the index.']);
    w.says.speaksUp = true;
    await w.pass();
    expect(w.lastOf(TODAY).text).toBe('Plan 2 is ready.');
  });

  it('begins the chat of the day where there is none, and takes the next word there', async () => {
    const w = setUp();
    w.lists['demo'] = [item('1')];
    await w.pass();
    const [path] = [...w.files.keys()];
    expect(path).toBe('chats/2026/12/2026-12-28-plan-1-is-ready.md');
    w.lists['demo'] = [item('1'), item('1', { key: 'result', text: 'Done.' })];
    await w.pass();
    expect([w.files.size, w.turnsOf(path!).map(({ text }) => text)]).toEqual([1, ['Plan 1 is ready.', 'Done.']]);
  });

  it('once more when it comes back, but not after the plugin only did not know', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    for (const list of [[item('1')], null, [item('1')], [], [item('1')]]) {
      w.lists['demo'] = list;
      await w.pass();
    }
    expect(w.turnsOf(TODAY).filter(({ meta }) => meta.news !== undefined)).toHaveLength(2);
  });

  it('nothing new of a thing the plugin does not know yet, and nothing again, while the others go on', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    const unknown = { id: '1', unknown: true } as const;
    for (const list of [[item('1'), item('2')], [unknown, item('1', { key: 'next' }), item('3')], [item('1'), item('2'), item('3')]]) {
      w.lists['demo'] = list;
      await w.pass();
    }
    expect(w.turnsOf(TODAY).slice(2).map(({ text }) => text)).toEqual(['Plan 1 is ready.\n\nPlan 2 is ready.', 'Plan 3 is ready.', 'Plan 2 is ready.']);
  });

  it('after her answer and after he stopped writing, in one message with what came meanwhile', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    const end = w.answer();
    w.lists['demo'] = [item('1')];
    await w.pass();
    w.news.typing(TODAY);
    end();
    await vi.advanceTimersByTimeAsync(TOGETHER_MS);
    w.lists['demo'] = [item('1'), item('2')];
    expect(w.turnsOf(TODAY)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(TYPING_MS);
    await w.news.idle();
    expect(w.turnsOf(TODAY).slice(2).map(({ text }) => text)).toEqual(['Plan 1 is ready.\n\nPlan 2 is ready.']);
  });

  it('not while he writes below the first answer of a chat, whose name his window does not know yet', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    const end = w.answer();
    w.lists['demo'] = [item('1')];
    await w.pass();
    w.news.typing(null);
    end();
    await vi.advanceTimersByTimeAsync(TYPING_MS - 1);
    await w.news.idle();
    expect(w.turnsOf(TODAY)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await w.news.idle();
    expect(w.lastOf(TODAY).text).toBe('Plan 1 is ready.');
  });

  it('marks the chat for what the sentence holds, and says only that something waits where it is held back', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.lists['demo'] = [item('1', { private: true, foreign: ['Mails'] }), item('2', { text: null })];
    await w.pass();
    expect(w.reads).toEqual([[TODAY, { private: true, foreign: ['Mails'] }]]);
    expect(w.lastOf(TODAY).text).toBe('Plan 1 is ready.\n\nSomething waits.');
    expect(w.lastOf(TODAY).meta.news![1]).toEqual({ ability: 'demo', id: '2', why: 'waits', closed: true });
  });

  it('a private sentence only where the model of that chat may read it, whatever the default one may', async () => {
    const own = 'chats/2026/12/2026-12-20-own.md';
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00'), [own]: chat('2026-12-20T08:00:00', 'about: "demo::1"\n') });
    w.says.cloud = [own];
    w.lists['demo'] = [item('1', { private: true }), item('2', { private: true })];
    await w.pass();
    expect([w.lastOf(own).text, w.lastOf(own).meta.news]).toEqual(['Something waits.', [{ ability: 'demo', id: '1', why: 'waits', closed: true }]]);
    expect(w.lastOf(TODAY).text).toBe('Plan 2 is ready.');
    expect(w.reads).toEqual([[TODAY, { private: true, foreign: [] }]]);
    // The other way round: the default one may not, the one of the chat may.
    const v = setUp({ [own]: chat('2026-12-20T08:00:00', 'about: "demo::1"\n') });
    v.says.defaultMay = false;
    v.lists['demo'] = [item('1', { private: true })];
    await v.pass();
    expect(v.lastOf(own).text).toBe('Plan 1 is ready.');
  });

  it('a private sentence not into a chat that got another model while the lists were read', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.says.turnsCloud = true;
    w.lists['demo'] = [item('1', { private: true })];
    await w.pass();
    expect(w.turnsOf(TODAY)).toHaveLength(2);
    await w.pass();
    expect(w.lastOf(TODAY).text).toBe('Something waits.');
  });

  it('not while models are off, and not in the chats of another workspace', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.lists['demo'] = [item('1')];
    w.says.enabled = false;
    await w.pass();
    w.says.enabled = true;
    w.says.workspace = 'w2';
    await w.pass();
    expect([w.turnsOf(TODAY).length, w.config.size]).toEqual([2, 0]);
    w.news.stop();
    w.says.workspace = 'w1';
    await w.pass();
    expect(w.turnsOf(TODAY)).toHaveLength(2);
  });

  it('not into the chat of another folder that came to the front while it was read', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    Object.assign(w.says, { workspace: null, switchTo: 'v2' });
    w.lists['demo'] = [item('1')];
    await w.pass();
    expect(w.turnsOf(TODAY)).toHaveLength(2);
  });

  it('again where he took it out of the chat with the question above it, if it still waits', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    const cut = async (): Promise<void> => {
      w.news.cut(TODAY);
      await w.news.idle();
      await w.pass();
    };
    w.lists['demo'] = [item('1'), item('2')];
    await w.pass();
    await cut();
    expect(w.turnsOf(TODAY)).toHaveLength(3); // nothing went
    w.files.set(TODAY, '---\nkind: chat\nupdated: 2026-12-28T08:00:00\n---\n');
    w.lists['demo'] = [item('2')];
    await cut();
    expect(w.turnsOf(TODAY).map(({ text }) => text)).toEqual(['Plan 2 is ready.']);
  });

  it('as the words it is: no link, picture or list, and whose they are', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    const words = ['1. ![a](https://a.example/p.png) and [b](https://b.example)', '- www.a.example #tag <img src=x> [[note]] `c` C:\\_x_'];
    w.lists['demo'] = words.map((text, at) => item(String(at), { text, foreign: ['Mails'] }));
    await w.pass();
    const { text, meta } = w.lastOf(TODAY);
    expect(newsSaid(text, 2)).toEqual(words);
    expect(text).not.toContain('![');
    expect(meta.news!.map(({ foreign }) => foreign)).toEqual([['Mails'], ['Mails']]);
  });

  it('again later where the chat could not be written, into the one it began', async () => {
    const w = setUp();
    w.lists['demo'] = [item('1')];
    w.says.failing = true;
    await w.pass();
    expect([w.files.size, w.log.length, w.told]).toEqual([1, 1, []]);
    w.says.failing = false;
    await w.pass();
    expect([w.files.size, w.told.length]).toEqual([1, 1]);
  });

  it('a chat he saw is unread no more, over a restart too', async () => {
    const w = setUp({ [TODAY]: chat('2026-12-28T08:00:00') });
    w.lists['demo'] = [item('1')];
    await w.pass();
    expect(await w.start().unread()).toEqual([TODAY]);
    await w.news.seen(TODAY);
    expect([await w.news.unread(), await w.start().unread()]).toEqual([[], []]);
  });
});
