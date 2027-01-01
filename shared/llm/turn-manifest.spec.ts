import { describe, expect, it } from 'vitest';
import { manifestFor, manifestViewOf, programContextOf, type ProgramContext } from './turn-manifest';

const view = (program?: ProgramContext) =>
  manifestViewOf(
    manifestFor({
      at: new Date(0),
      turnAt: new Date(0),
      conversation: 'chats/a.md',
      provider: 'claude-code',
      model: 'claude-sonnet-5-5',
      local: false,
      contextWindow: 100_000,
      assembly: {
        layers: [{ id: 'who', group: 'identity', tokens: 1_000, dropped: false }, { id: 'ask', group: 'turn', tokens: 500, dropped: false }],
        conversation: { turns: 0, tokens: 0, droppedTurns: 0 },
        totalTokens: 1_500,
        budgetTokens: 90_000,
        overBudget: false,
      },
      tools: { offered: [], called: [] },
      usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, rounds: 0 },
      ...(program === undefined ? {} : { program }),
    }),
  );

describe('the context of an answer of an agent program, which keeps the conversation itself', () => {
  it('is what the program counted: the conversation of its session is the chat', () => {
    expect(view({ tokens: 61_500, window: 200_000, turns: 7 })).toMatchObject({ totalTokens: 61_500, budgetTokens: 200_000, identityTokens: 1_000, conversationTokens: 60_000, conversationTurns: 7, costUsd: null });
  });

  it('counts the instructions of the program to the identity in a new session', () => {
    expect(view({ tokens: 9_500, window: 200_000, turns: 0 })).toMatchObject({ identityTokens: 9_000, conversationTokens: 0, conversationTurns: 0 });
  });

  it('is the estimate where no program said its window', () => {
    expect(programContextOf({ usage: { inputTokens: 5 } }, 2)).toBeUndefined();
    expect(programContextOf({ contextWindow: 200_000 }, 2)).toBeUndefined();
    expect(view()).toMatchObject({ totalTokens: 1_500, budgetTokens: 90_000 });
  });
});
