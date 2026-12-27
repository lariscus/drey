import { describe, expect, it } from 'vitest';
import { assemble, estimateTokens, type Assembly, type ChatMessage, type HistoryTurn } from './index';

const AGAIN = new Set(['vault_read']);
const fill = (seed: string, tokens: number): string => `${seed} ${'x'.repeat(tokens * 4)}`.slice(0, tokens * 4);

/** One question with its answer; the answer read `reads` notes of 500 tokens each. */
function exchange(n: number, reads = 2): HistoryTurn[] {
  const messages: ChatMessage[] = Array.from({ length: reads }, (_, at) => `c${n}-${at}`).flatMap((id): ChatMessage[] => [
    { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name: 'vault_read', arguments: `{"path":"${id}.md"}` } }] },
    { role: 'tool', tool_call_id: id, content: fill(`text of ${id}`, 500) },
  ]);
  return [{ role: 'user', text: fill(`question ${n}`, 50) }, { role: 'assistant', text: '', messages: [...messages, { role: 'assistant', content: fill(`answer ${n}`, 100) }] }];
}
const chat = (exchanges: number, reads = 2): HistoryTurn[] => Array.from({ length: exchanges }, (_, n) => exchange(n, reads)).flat();
const built = (history: readonly HistoryTurn[], tokens: number, again: ReadonlySet<string> | undefined = AGAIN, message = 'And now?'): Assembly =>
  assemble({ system: [{ id: 'identity', group: 'identity', text: 'You help.' }], history, turn: [{ id: 'message', group: 'turn', text: message }] }, { contextTokens: tokens, reserveTokens: 0 }, again);
const results = ({ prompt }: Assembly): readonly boolean[] => prompt.messages.filter(({ role }) => role === 'tool').map(({ content }) => content!.startsWith('text of '));
const same = (a: Assembly, b: Assembly): number => a.prompt.messages.findIndex((message, at) => JSON.stringify(message) !== JSON.stringify(b.prompt.messages[at]));

describe('assemble with old tool results (req-608)', () => {
  it('sends the oldest results as a line and keeps every word where whole exchanges were left out before', () => {
    const before = assemble({ system: [], history: chat(12), turn: [{ id: 'message', group: 'turn', text: 'And now?' }] }, { contextTokens: 10_000, reserveTokens: 0 });
    expect(before.manifest.conversation.droppedTurns).toBeGreaterThan(0);
    const now = built(chat(12), 10_000);
    expect(now.manifest.conversation).toMatchObject({ turns: 24, droppedTurns: 0 });
    const whole = results(now);
    expect(whole[0]).toBe(false);
    expect(whole.at(-1)).toBe(true);
    expect(whole.indexOf(true)).toBe(whole.lastIndexOf(false) + 1);
  });

  it('counts what is sent, not what stood there', () => {
    const { prompt, manifest } = built(chat(12), 10_000);
    const sent = prompt.messages.reduce((sum, { content, tool_calls: calls }) => sum + estimateTokens(content ?? '') + estimateTokens(JSON.stringify(calls ?? '')), 0);
    expect(Math.abs(manifest.totalTokens - sent) / sent).toBeLessThan(0.1);
    expect(manifest.overBudget).toBe(false);
  });

  it('changes nothing below three quarters of the room, and nothing without the names of what can be read again', () => {
    expect(results(built(chat(5), 10_000))).not.toContain(false);
    expect(results(assemble({ system: [], history: chat(8), turn: [] }, { contextTokens: 10_000, reserveTokens: 0 }))).not.toContain(false);
  });

  it('keeps the beginning the same over many questions: it changes about once in a quarter of the room', () => {
    let changes = 0;
    let before = built(chat(4), 40_000);
    for (let n = 5; n <= 60; n++) {
      const now = built(chat(n), 40_000);
      const at = same(before, now);
      changes += at < before.prompt.messages.length - 1 ? 1 : 0;
      before = now;
    }
    expect(before.manifest.conversation.droppedTurns).toBe(0);
    expect(changes).toBeGreaterThan(0);
    expect(changes).toBeLessThanOrEqual(5);
  });

  it('keeps the results of the last answer whole while it fits, though a quarter is not cleared by then', () => {
    const history = [...Array.from({ length: 40 }, (_, n) => exchange(n, 0)).flat(), ...exchange(40, 4)];
    const now = built(history, 10_500);
    expect(now.manifest.totalTokens).toBeGreaterThan(7_875);
    expect(results(now)).toEqual([true, true, true, true]);
  });

  it('leaves out the words of an exchange only after every result went', () => {
    const now = built(chat(40), 7_000);
    expect(now.manifest.conversation.droppedTurns).toBeGreaterThan(0);
    expect(results(now)).not.toContain(true);
  });

  it('makes room for a long message the same way', () => {
    const now = built(chat(8), 12_000, AGAIN, fill('look at this', 6_000));
    expect(now.manifest).toMatchObject({ overBudget: false, conversation: { droppedTurns: 0 } });
    expect(results(now)).toContain(true);
  });

  it('keeps each call with its result, and the history it was given', () => {
    const history = chat(12);
    const as = JSON.stringify(history);
    const { messages } = built(history, 10_000).prompt;
    const calls = messages.flatMap(({ tool_calls: made }) => (made ?? []).map(({ id }) => id));
    expect(messages.flatMap(({ tool_call_id: id }) => (id === undefined ? [] : [id]))).toEqual(calls);
    expect(JSON.stringify(history)).toBe(as);
    expect(built(history, 10_000)).toEqual(built(history, 10_000));
  });
});
