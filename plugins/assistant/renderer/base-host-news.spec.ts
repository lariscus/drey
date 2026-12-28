// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { THINGS_CHANGED } from '../shared/ability-card';
import { NEWS_IPC, NEWS_TOLD } from '../shared/news';
import { assistantWorld, chatNote, settle, type WorldOptions } from './base-host-fixtures';
import { localToday } from './work';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';

/** What Pia says by herself, and a chat whose thing is gone (ADR-0214), drawn by the base host. */
withResizeObserver({ beforeAll, afterAll });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

const TODAY = `chats/${localToday()}-hello.md`;
const NEWS = '\n## Assistant\n<!-- drey: {"news":[{"ability":"demo","id":"1","why":"waits"}]} -->\n\nThe plan is ready.\n';
const about = (key: string): string => chatNote('Alpha', '2026-12-01T10:00:00').replace('---\n', `---\nabout: "${key}"\n`);
const GONE = 'What this chat was about cannot be found now.';

async function start(options: WorldOptions = {}, mounted = true) {
  const w = assistantWorld(options);
  stop = w.stop;
  if (mounted) {
    w.mount();
  }
  await settle();
  /** Main wrote into a chat. */
  const speak = async (chat: string, day = true): Promise<void> => {
    w.notes.set(chat, `${w.notes.get(chat) ?? '---\nkind: chat\nupdated: 2026-12-28T09:00:00\n---\n'}${NEWS}`);
    w.unread.add(chat);
    await w.push(NEWS_TOLD, { chat, day });
  };
  const rows = async (): Promise<unknown> => (await w.targets().find(({ id }) => id === 'assistant.chat')!.chats!()).map(({ id, pending }) => [id, pending]);
  return { ...w, speak, rows };
}

describe('what she says by herself', () => {
  it('stands in the open chat at once and counts as seen', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00') } });
    w.type('Half a thought');
    await w.speak(TODAY);
    expect([w.shows('The plan is ready.'), w.typed(), w.attention()]).toEqual([true, 'Half a thought', false]);
    expect(w.told).toContainEqual([NEWS_IPC.typing, TODAY]);
    expect(w.told).toContainEqual([NEWS_IPC.seen, TODAY]);
  });

  it('main hears that he writes in a chat without a name too, and at once in the next one', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00') } });
    await w.select(null);
    w.type('Half a thought');
    await w.select(TODAY);
    w.type('Another');
    expect(w.told.filter(([channel]) => channel === NEWS_IPC.typing)).toEqual([[NEWS_IPC.typing, null], [NEWS_IPC.typing, TODAY]]);
  });

  it('lights the panel and its chat in the list while he is in another one, which stays', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00'), 'chats/a.md': about('demo::1') }, things: { t: { id: '1', title: 'Bake' } } });
    await w.speak('chats/a.md', false);
    expect([w.shows('A of Today'), w.shows('The plan is ready.'), w.attention()]).toEqual([true, false, true]);
    expect(await w.rows()).toEqual([[TODAY, undefined], ['chats/a.md', 1]]);
    await w.select('chats/a.md');
    expect([w.shows('The plan is ready.'), w.attention()]).toEqual([true, false]);
  });

  it('is unread until the panel shows it', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00') }, unread: [TODAY] }, false);
    expect(w.attention()).toBe(true);
    w.mount();
    await settle();
    expect(w.attention()).toBe(false);
  });

  it('is drawn as the words it is, and main hears where a question and all after it went out', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00') } });
    await w.speak(TODAY);
    w.notes.set(TODAY, w.notes.get(TODAY)!.replace('The plan is ready.', '\\[\\[note\\]\\] \\*\\*now\\*\\*'));
    await w.select(TODAY);
    expect(w.shows('[[note]] **now**')).toBe(true);
    const target = w.targets().find(({ id }) => id === 'assistant.chat')!;
    const answer = (await target.thread()).messages.find(({ actions }) => actions?.some(({ id }) => id === 'retry'))!;
    void target.actOnMessage!(answer.id, 'retry');
    await settle();
    expect(w.told).toContainEqual([NEWS_IPC.cut, TODAY]);
  });

  it('what a page outside Drey wrote into the open chat while his own message ran stands there after it', async () => {
    const w = await start({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00') } });
    await w.ask('At the desk');
    await w.speak(TODAY, false);
    expect(w.shows('The plan is ready.')).toBe(false);
    await w.started.at(-1)!.answer();
    await settle();
    expect(w.shows('The plan is ready.')).toBe(true);
  });

  it('lights nothing for a chat that is gone', async () => {
    const w = await start({ unread: ['chats/gone.md'] });
    expect(w.attention()).toBe(false);
  });

  it('opens the chat of the day only before an empty one of the day in which he wrote nothing', async () => {
    const empty = await start();
    await empty.speak(TODAY);
    expect(empty.shows('The plan is ready.')).toBe(true);
    empty.stop();
    const writing = await start();
    writing.type('Half a thought');
    await writing.speak(TODAY);
    expect([writing.shows('The plan is ready.'), writing.typed(), writing.attention()]).toEqual([false, 'Half a thought', true]);
    writing.stop();
    const anew = await start();
    await anew.select(null);
    await anew.speak(TODAY);
    expect(anew.shows('The plan is ready.')).toBe(false);
  });
});

describe('a chat whose thing is gone', () => {
  const notes = { 'chats/a.md': about('demo::1') };
  const chatThread = async (w: Awaited<ReturnType<typeof start>>) => w.targets().find(({ id }) => id === 'assistant.chat')!;

  it('says so, stays readable, and is quiet again once the thing is back', async () => {
    const things: Record<string, { id: string; title?: string }> = { t: { id: '1' } };
    const w = await start({ notes, things });
    await w.select('chats/a.md');
    expect([(await (await chatThread(w)).thread()).notice, w.shows('A of Alpha')]).toEqual([GONE, true]);
    things['t'] = { id: '1', title: 'Bake' };
    await w.push(THINGS_CHANGED);
    expect((await (await chatThread(w)).thread()).notice).toBeUndefined();
  });

  it('says it once he took it away only when he opens the chat again', async () => {
    const w = await start({ notes, things: { t: { id: '1' } } });
    await w.select('chats/a.md');
    const target = await chatThread(w);
    expect((await target.dismissNotice!()).notice).toBeUndefined();
    await w.ask('And without it?');
    await w.started.at(-1)!.answer();
    expect((await target.thread()).notice).toBeUndefined();
    await w.select('chats/a.md');
    expect((await target.thread()).notice).toBe(GONE);
  });
});
