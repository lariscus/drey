import { describe, expect, it, vi } from 'vitest';
import type { ScreenAnswer } from '../../../shared/plugin-api/renderer';
import { Awaited } from './awaited';

function open(on = true) {
  const listeners: (() => void)[] = [];
  const voice = { on, subscribe: (listener: () => void) => (listeners.push(listener), () => undefined) };
  const prepare = vi.fn();
  const awaited = new Awaited(voice, prepare);
  return { awaited, told: () => prepare.mock.calls.flat(), turn: (next: boolean) => ((voice.on = next), listeners.forEach((listener) => listener())) };
}
const screen = (talk?: { state(): string }) => {
  let now: ScreenAnswer | null = null;
  return { show: (no: number, state: ScreenAnswer['state']) => void (now = { no, state, text: 'x' }), answer: () => now, ...(talk === undefined ? {} : { talk }) };
};

describe('an answer that will be read', () => {
  it('is told when the message goes out and with its first words, each once', () => {
    const { awaited, told } = open();
    const chat = screen();
    awaited.hear(chat);
    chat.show(1, 'writing');
    awaited.hear(chat);
    awaited.hear(chat);
    chat.show(1, 'left');
    awaited.hear(chat);
    awaited.hear(chat);
    chat.show(2, 'writing');
    awaited.hear(chat);
    expect(told()).toEqual([true, false, true]);
  });

  it('is told as soon as the chat works, where the chat says so', () => {
    const { awaited, told } = open();
    let state = 'idle';
    const chat = screen({ state: () => state });
    awaited.hear(chat);
    state = 'working';
    awaited.hear(chat);
    awaited.hear(chat);
    expect(told()).toEqual([false]);
  });

  it('is told when reading begins, and never while nobody reads', () => {
    const { awaited, told, turn } = open(false);
    const chat = screen();
    chat.show(1, 'writing');
    awaited.hear(chat);
    expect(told()).toEqual([]);
    turn(true);
    turn(true);
    expect(told()).toEqual([false]);
  });
});
