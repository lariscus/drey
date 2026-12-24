import { describe, expect, it } from 'vitest';
import { A, B, tick, world } from './model-conversation-fake';

/** Two conversations at once (req-854), from the Assistant's `conversation.spec.ts` (req-940). */
describe('two conversations at once (req-854)', () => {
  async function two() {
    const w = world();
    const [a, b] = [w.make(), w.make()];
    await a.open(A);
    await b.open(B);
    const askA = a.ask('To A');
    await tick();
    const askB = b.ask('To B');
    await tick();
    const [turnA, turnB] = w.turns;
    return { w, a, b, askA, askB, turnA: turnA!, turnB: turnB! };
  }

  it('each takes only the words and the tool calls of its own turn; one landing leaves the other running', async () => {
    const { w, a, b, askB, turnA, turnB } = await two();
    turnA.sink.delta('alpha ');
    turnB.sink.delta('beta');
    turnA.sink.delta('more');
    // The same call id in both loops: each is a call of its own.
    turnA.sink.step({ phase: 'start', id: 'call-1', name: 'web_fetch', argsJson: '{"url":"a"}' });
    turnB.sink.step({ phase: 'start', id: 'call-1', name: 'web_fetch', argsJson: '{"url":"b"}' });
    turnB.sink.step({ phase: 'end', id: 'call-1', name: 'web_fetch', argsJson: '{}', ok: true });
    expect([a.streaming()?.text, b.streaming()?.text]).toEqual(['alpha more', 'beta']);
    expect([a.streaming()?.tools[0]?.state, b.streaming()?.tools[0]?.state]).toEqual(['running', 'done']);
    await w.land('Of B', B);
    expect(await askB).toBe(true);
    expect([a.asking(), b.asking()]).toEqual([true, false]);
  });

  it('Stop reaches only its own turn', async () => {
    const { a, b, askB, turnA } = await two();
    b.stop();
    expect(await askB).toBe(false);
    turnA.sink.delta('still here');
    expect([a.asking(), a.streaming()?.text, a.notice()]).toEqual([true, 'still here', null]);
  });
});
