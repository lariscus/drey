import { describe, expect, it } from 'vitest';
import { assemble, type HistoryTurn } from './index';

const history = (count: number): HistoryTurn[] => Array.from({ length: count }, (_, at) => ({ role: at % 2 === 0 ? 'user' : 'assistant', text: `${at} ${'word '.repeat(80)}` }));
const layers = (count: number) => ({ system: [{ id: 'persona', group: 'identity' as const, text: 'You are Pia.' }], history: history(count), turn: [{ id: 'owner', group: 'turn' as const, text: 'And now?' }] });

describe('a chat longer than the window', () => {
  it('leaves out its beginning in steps, so most turns begin like the one before', () => {
    const budget = { contextTokens: 4000, reserveTokens: 0 };
    const dropped = Array.from({ length: 60 }, (_, turn) => assemble(layers(turn * 2), budget).manifest).map(({ conversation, overBudget }) => (expect(overBudget).toBe(false), conversation.droppedTurns));
    expect(dropped[10]).toBe(0);
    expect(dropped.at(-1)).toBeGreaterThan(70);
    const changes = dropped.filter((count, at) => at > 0 && count !== dropped[at - 1]).length;
    expect(changes).toBeLessThanOrEqual(10);
  });

  it('never leaves out the last exchange for the sake of a step', () => {
    const { manifest } = assemble(layers(4), { contextTokens: 320, reserveTokens: 0 });
    expect(manifest.conversation).toMatchObject({ turns: 2, droppedTurns: 2 });
  });
});
