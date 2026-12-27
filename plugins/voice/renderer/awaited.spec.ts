import { describe, expect, it, vi } from 'vitest';
import type { ScreenAnswer, ScreenState, ScreenTalk } from '../../../shared/plugin-api/renderer';
import { Awaited } from './awaited';

function open(on = true) {
  const listeners: (() => void)[] = [];
  const voice = { on, subscribe: (listener: () => void) => (listeners.push(listener), () => undefined) };
  const prepare = vi.fn();
  const awaited = new Awaited(voice, prepare);
  return { awaited, told: () => prepare.mock.calls.flat(), turn: (next: boolean) => ((voice.on = next), listeners.forEach((listener) => listener())) };
}
const screen = () => {
  let now: ScreenAnswer | null = null;
  let state: ScreenState = 'idle';
  const talk = { state: () => state } as ScreenTalk;
  return { talk, answer: () => now, show: (no: number, how: ScreenAnswer['state']) => void (now = { no, state: how, text: 'x' }), does: (next: ScreenState) => void (state = next) };
};

describe('an answer that will be read', () => {
  it('is told when the message goes out and with its first words, each once', () => {
    const { awaited, told } = open();
    const chat = screen();
    awaited.hear(chat);
    chat.does('working');
    awaited.hear(chat);
    awaited.hear(chat);
    expect(told()).toEqual([false]);
    chat.show(1, 'writing');
    awaited.hear(chat);
    awaited.hear(chat);
    chat.does('idle');
    awaited.hear(chat);
    expect(told()).toEqual([false, true]);
  });

  it('that goes on after a card is still the same one', () => {
    const { awaited, told } = open();
    const chat = screen();
    chat.show(1, 'writing');
    (['working', 'approval', 'working'] as const).forEach((state) => (chat.does(state), awaited.hear(chat)));
    expect(told()).toEqual([true, false]);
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
