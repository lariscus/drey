// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { askOfTurn } from '../../shared/ask-turn';
import { assistantWorld, doc, settle, type WorldOptions } from '../base-host-fixtures';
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
  return { ...w, press, sent };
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
