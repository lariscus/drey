// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AWAY_IPC, AWAY_RUNS } from '../shared/away';
import { assistantWorld, chatNote, settle } from './base-host-fixtures';
import { localToday } from './work';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';

/** A turn of a page outside Drey in the chat the window shows (ADR-0215), drawn by the base host. */
withResizeObserver({ beforeAll, afterAll });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

const TODAY = `chats/${localToday()}-hello.md`;
const OTHER = 'chats/a.md';

async function start() {
  const w = assistantWorld({ notes: { [TODAY]: chatNote('Today', '2026-12-28T08:00:00'), [OTHER]: chatNote('Alpha', '2026-12-01T10:00:00') } });
  stop = w.stop;
  w.mount();
  await settle();
  return { ...w, stops: () => w.told.filter(([channel]) => channel === AWAY_IPC.stop).map(([, chat]) => chat) };
}

describe('a turn of the phone in the open chat', () => {
  it('shows Stop here too, and Stop ends it', async () => {
    const w = await start();
    await w.push(AWAY_RUNS, [{ chat: TODAY, since: Date.now() }]);
    const [stopping] = [w.button().title];
    w.button().click();
    await settle();
    expect(w.stops()).toEqual([TODAY]);
    await w.push(AWAY_RUNS, []);
    expect(w.button().title).not.toBe(stopping);
  });

  it('lets a message wait that he writes here meanwhile, which goes out after it', async () => {
    const w = await start();
    await w.push(AWAY_RUNS, [{ chat: TODAY, since: Date.now() }]);
    await w.ask('Then this');
    expect(w.started).toHaveLength(0);
    await w.push(AWAY_RUNS, []);
    expect(w.started.map(({ turn }) => [turn.text, turn.conversation.id])).toEqual([['Then this', TODAY]]);
  });

  it('holds him in no chat: he opens another, or begins one, and nothing runs there', async () => {
    const w = await start();
    await w.push(AWAY_RUNS, [{ chat: TODAY, since: Date.now() }]);
    await w.select(OTHER);
    expect(w.shows('A of Alpha')).toBe(true);
    await w.select(TODAY);
    await w.select(null);
    expect(w.shows('A of Today')).toBe(false);
    await w.ask('Here');
    expect([w.started.map(({ turn }) => turn.conversation.id), w.stops()]).toEqual([[null], []]);
  });
});
