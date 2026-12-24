import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelTurn } from '../../../../shared/plugin-api/renderer';
import { A, B, tick, world } from './model-conversation-fake';

describe('what a conversation hands the host to draw (req-962)', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('the first turn of a new chat lands with the ids it was drawn with while it ran, so an unfolded step stays unfolded', async () => {
    const w = world();
    const c = w.make();
    const sent = c.ask('Hello?');
    await tick();
    w.turns[0]!.sink.delta('Yes');
    const live = c.live().map((one) => one.id);
    expect(live).toHaveLength(2);
    await w.land('Yes.', 'chats/new.md');
    await sent;
    expect(c.chat()).toBe('chats/new.md');
    expect(c.messages().map((one) => one.id)).toEqual(live);
    // The same ids still name their turns: Replay finds the question.
    expect((await c.rewind(live[1]!))?.text).toBe('Hello?');
    // The next new chat has ids of its own: nothing it draws is taken for the last one's.
    c.startNew();
    void c.ask('Again?');
    expect(live).not.toContain(c.live()[0]!.id);
  });

  it('the messages are made once per read of the note, never on a streamed word; the running turn has the ids it lands with', async () => {
    const asked: string[] = [];
    const w = world({ cards: (turn) => (asked.push(turn.id), {}) });
    const c = w.make();
    await c.open(A);
    const before = c.messages();
    expect(before.map((one) => [one.id, one.text])).toEqual([[`${A}#t0`, 'Q of A'], [`${A}#t1`, 'A of A']]);
    const sent = c.ask('More?');
    await tick();
    w.turns[0]!.sink.delta('Yes');
    expect(c.messages()).toBe(before);
    expect(c.live().map((one) => [one.id, one.text, one.streaming])).toEqual([[`${A}#t2`, 'More?', true], [`${A}#t3`, 'Yes', true]]);
    expect(asked).toEqual([`${A}#t1`]);
    await w.land('Yes.');
    await sent;
    expect([c.messages().map((one) => one.id).slice(2), c.live()]).toEqual([[`${A}#t2`, `${A}#t3`], []]);
  });

  it('the cards are asked for the turns of the chat drawn: while the next one is read it is still the one being left', async () => {
    const asked: ModelTurn[] = [];
    const w = world({ cards: (turn) => (asked.push(turn), {}) });
    const [c, other] = [w.make(), w.make()];
    await c.open(A);
    const release = w.hold(B);
    void c.open(B);
    expect(c.messages().map((one) => one.id)).toEqual([`${A}#t0`, `${A}#t1`]);
    await release();
    expect(c.messages().map((one) => one.id)).toEqual([`${B}#t0`, `${B}#t1`]);
    expect(asked.map((one) => [one.chat, one.turn.text])).toEqual([[A, 'A of A'], [B, 'A of B']]);
    expect(other.messages()).toEqual([]);
  });

  it('cards that throw cost no send, no answer and no next turn', async () => {
    const w = world({
      cards: () => {
        throw new Error('the plugin broke');
      },
    });
    const c = w.make();
    await c.open(A);
    c.subscribe(() => void c.messages()); // the host draws on every change
    for (const [question, answer] of [['One', 'First.'], ['Two', 'Second.']] as const) {
      const sent = c.ask(question);
      await tick();
      await w.land(answer);
      expect([await sent, c.error(), c.asking(), c.messages().at(-1)?.text]).toEqual([true, null, false, answer]);
    }
  });
});
