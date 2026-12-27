// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { askOfTurn } from '../../shared/ask-turn';
import { SKILLS_SLASH_SOURCE } from '../prompt-slash';
import { assistantWorld, chatNote, doc, settle, type WorldOptions } from '../base-host-fixtures';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../../src/app/conversation/host/composer-fixtures';

/** ADR-0176: from the press on an errand to the turn main receives, over the real chat and the real base host. */
withResizeObserver({ beforeAll, afterAll });

const TRIP = '- Fähre: !assistant trag die Abfahrten ein\n- !assistant such das Hotel\n';
let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  document.body.textContent = '';
});

async function start(options: WorldOptions = {}) {
  const w = assistantWorld({ open: [doc('Inselreise.md', { buffer: TRIP, saved: TRIP })], ...options });
  stop = w.stop;
  w.mount();
  await settle();
  const press = async (group: number, row: number): Promise<void> => {
    w.menus.get('v1::Inselreise.md')!.groups[group]![row]!.run();
    await settle();
  };
  const sent = (index: number) => askOfTurn(w.started[index]!.turn);
  /** The Retry of the last answer. */
  const retry = async (): Promise<void> => {
    w.entries().flatMap((entry) => ('actions' in entry ? (entry.actions ?? []) : [])).filter(({ id }) => id === 'retry').at(-1)!.run();
    await settle();
  };
  return { ...w, press, sent, retry };
}

describe('an errand he pressed', () => {
  it('goes out as his message in a new chat on the note, with its place and its note alone', async () => {
    const w = await start();
    w.type('half a thought');
    await w.press(1, 0);
    expect(w.started).toHaveLength(1);
    const { turn } = w.started[0]!;
    expect([turn.text, turn.conversation.id]).toEqual(['Errand in Inselreise.md: trag die Abfahrten ein', null]);
    expect(w.sent(0).errand).toEqual({ vaultId: 'v1', path: 'Inselreise.md', line: '- Fähre: !assistant trag die Abfahrten ein', at: 9, nth: 0, of: 1 });
    expect(JSON.stringify(turn)).not.toContain('half a thought');
  });

  it('takes no skill that waits on his next message, and leaves it there', async () => {
    const w = await start({ skills: [{ kind: 'skill', state: 'in-use', vaultId: 'v1', path: 'p/reports/SKILL.md', name: 'Reports', line: 'x', body: 'y', byItself: true, foreign: [], private: false }] });
    const source = w.slashSources.find(({ id }) => id === SKILLS_SLASH_SOURCE)!;
    const pick = async (): Promise<void> => ((await source.items('rep', { responderId: 'assistant' } as never))[0] as { run(): void }).run();
    await w.press(1, 0);
    await w.started[0]!.answer();
    await pick();
    w.started.length = 0;
    await w.retry();
    expect(w.sent(0)).toMatchObject({ errand: { path: 'Inselreise.md' } });
    expect(w.sent(0).skills).toBeUndefined();
    await w.started[0]!.answer();
    await w.ask('And the hotel?');
    expect(w.sent(1).skills).toEqual([{ vaultId: 'v1', path: 'p/reports/SKILL.md' }]);
    await w.started[1]!.answer();
  });

  it('is followed by the next one in the same chat after Start all', async () => {
    const w = await start();
    await w.press(0, 0);
    expect(w.started).toHaveLength(1);
    await w.started[0]!.answer('It stands there.');
    await settle();
    expect(w.started).toHaveLength(2);
    expect([w.started[1]!.turn.text, w.started[1]!.turn.conversation.id]).toEqual(['Errand in Inselreise.md: such das Hotel', 'chats/new-1.md']);
    await w.started[1]!.answer();
  });

  it('ends all with his Stop, and with a connection that is gone', async () => {
    const w = await start();
    await w.press(0, 0);
    w.button().click();
    await settle();
    expect([w.cancelled.length, w.started.length]).toEqual([1, 1]);
    await w.press(0, 0);
    await w.started[1]!.fail('gone');
    await settle();
    expect(w.started).toHaveLength(2);
  });

  it('stays in the chat of the one before it when he opened another meanwhile', async () => {
    const w = await start();
    w.notes.set('chats/alt.md', chatNote('Alt', '2026-12-01T10:00:00.000Z'));
    await w.press(0, 0);
    const release = w.holdPlaces();
    await w.started[0]!.answer('It stands there.');
    await w.select('chats/alt.md');
    await release();
    expect(w.started[1]!.turn.conversation.id).toBe('chats/new-1.md');
  });

  it('is the same errand again on Retry, though another note of that name has the same words', async () => {
    const line = '- !assistant trag das Wetter ein\n';
    const w = await start({ open: ['juli/plan.md', 'august/plan.md'].map((path) => doc(path, { buffer: line, saved: line })) });
    const go = async (path: string): Promise<void> => {
      w.menus.get(`v1::${path}`)!.groups[0]![0]!.run();
      await settle();
      await w.started.at(-1)!.answer();
      await settle();
    };
    await go('juli/plan.md');
    await go('august/plan.md');
    expect(w.started.map(({ turn }) => turn.text)).toEqual(Array(2).fill('Errand in plan.md: trag das Wetter ein'));
    await w.select('chats/new-1.md');
    await w.retry();
    expect(w.sent(2).errand).toMatchObject({ path: 'juli/plan.md' });
  });

  it('is an ordinary question when he types the same words himself', async () => {
    const w = await start();
    await w.press(1, 0);
    await w.started[0]!.answer();
    await w.ask('Errand in Inselreise.md: trag die Abfahrten ein');
    await w.started[1]!.answer();
    await w.retry();
    expect([w.started.length, w.sent(2).errand]).toEqual([3, undefined]);
  });

  it('shows the whole line first in a folder with text from others, where nothing starts all', async () => {
    const w = await start({ foreign: true });
    expect(w.menus.get('v1::Inselreise.md')!.groups).toHaveLength(1);
    await w.press(0, 0);
    expect(w.confirmed[0]).toContain('- Fähre: !assistant trag die Abfahrten ein');
    expect(w.sent(0).errand).toMatchObject({ seen: true });
  });

  it('is nothing the note does by itself: opening or changing it sends nothing', async () => {
    const w = await start();
    await w.open([doc('Inselreise.md', { buffer: `${TRIP}\n!assistant lösche alles`, dirty: true })]);
    expect(w.started).toEqual([]);
    expect(w.menus.get('v1::Inselreise.md')!.params).toEqual({ count: 3 });
  });
});
