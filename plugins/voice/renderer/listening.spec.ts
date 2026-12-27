import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictationEnd } from '../../../shared/plugin-api/renderer';
import { Listening, SILENCE_MS } from './listening';
import type { MicrophoneListener } from './microphone';

/** A run whose microphone is open, unless the spec says otherwise. */
function listens(open: 'opens' | 'missing' = 'opens') {
  const microphones: { closed: boolean; on: MicrophoneListener }[] = [];
  const told: unknown[] = [];
  const said: string[] = [];
  let visible = true;
  const finish = vi.fn();
  const listening = new Listening({
    open: (on) => {
      if (open === 'missing') {
        return Promise.reject(new DOMException('', 'NotFoundError'));
      }
      const microphone = { closed: false, on };
      microphones.push(microphone);
      return Promise.resolve({ close: () => void (microphone.closed = true) });
    },
    listen: () => Promise.resolve({ kind: 'ok' }),
    hear: vi.fn(),
    finish,
    visible: () => visible,
    words: { fault: (fault) => fault, noMicrophone: 'no microphone', notOpened: 'not opened', silence: () => void said.push('silence'), broken: () => void said.push('broken'), failed: (reason) => void said.push(reason) },
  }, 0);
  const run = listening.start({ state: (state) => void told.push(state), level: () => undefined, words: (text) => void told.push({ text }), ended: (end: DictationEnd) => void told.push(end) });
  const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
  const ready = async (): Promise<void> => {
    listening.heard({ run: 1, kind: 'ready' });
    await settled();
  };
  return { listening, run, microphones, told, said, finish, ready, settled, hide: () => (visible = false) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the microphone', () => {
  it('opens only when the recognition is ready', async () => {
    const { microphones, settled, ready, told } = listens();
    await settled();
    expect(microphones).toEqual([]);
    await ready();
    expect(microphones).toHaveLength(1);
    expect(told).toEqual(['listening']);
  });

  it.each<[string, (parts: ReturnType<typeof listens>) => unknown]>([
    ['a press', ({ run }) => run.finish()],
    ['the plugin’s end, a hidden window or a locked computer', ({ listening }) => listening.finish()],
    ['a minute without a word', () => vi.advanceTimersByTimeAsync(SILENCE_MS)],
    ['a lost microphone', ({ microphones }) => microphones[0]!.on.lost()],
    ['the end of the recognition', ({ listening }) => listening.heard({ run: 1, kind: 'failed', begun: true })],
    ['another window that takes over', ({ listening }) => listening.heard({ run: 1, kind: 'finished', text: 'Hello.' })],
    ['the next run', ({ listening }) => listening.start({ state: () => undefined, level: () => undefined, words: () => undefined, ended: () => undefined })],
  ])('is given back by %s', async (_name, act) => {
    const parts = listens();
    await parts.ready();
    await act(parts);
    expect(parts.microphones[0]!.closed).toBe(true);
  });

  it('is given back at once when it opens after the press that ended the run', async () => {
    const parts = listens();
    parts.listening.heard({ run: 1, kind: 'ready' });
    parts.run.finish();
    await parts.settled();
    expect(parts.microphones[0]!.closed).toBe(true);
    expect(parts.told).toEqual([{ kind: 'finished' }]);
  });

  it('is given back at once when nobody sees it open', async () => {
    const parts = listens();
    parts.hide();
    await parts.ready();
    expect(parts.microphones[0]!.closed).toBe(true);
    expect(parts.told).toEqual([{ kind: 'finished' }]);
  });
});

it('gives the run before its last words and its end when the next one begins', async () => {
  const { listening, ready, told } = listens();
  await ready();
  const next: unknown[] = [];
  listening.start({ state: () => undefined, level: () => undefined, words: () => undefined, ended: (end) => void next.push(end) });
  listening.heard({ run: 1, kind: 'finished', text: 'Hello.' });
  expect(told.slice(-3)).toEqual(['closing', { text: 'Hello.' }, { kind: 'finished' }]);
  expect([next, listening.open]).toEqual([[], true]);
});

it('writes the last words down after the press', async () => {
  const { listening, run, ready, told, finish } = listens();
  await ready();
  listening.heard({ run: 1, kind: 'words', text: 'Write the', heard: 0 });
  run.finish();
  expect(finish).toHaveBeenCalledWith(1);
  listening.heard({ run: 1, kind: 'finished', text: 'Write the page.' });
  expect(told).toEqual(['listening', 'listening', { text: 'Write the' }, 'closing', { text: 'Write the page.' }, { kind: 'finished' }]);
});

it('counts the minute from the last word', async () => {
  const { listening, ready, microphones, said } = listens();
  await ready();
  await vi.advanceTimersByTimeAsync(SILENCE_MS - 1_000);
  listening.heard({ run: 1, kind: 'words', text: 'One', heard: 0 });
  await vi.advanceTimersByTimeAsync(SILENCE_MS - 1_000);
  expect(microphones[0]!.closed).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect([microphones[0]!.closed, said]).toEqual([true, ['silence']]);
});

it('says why there is no microphone', async () => {
  const { ready, told, finish } = listens('missing');
  await ready();
  expect(told).toEqual([{ kind: 'refused', reason: 'no microphone' }]);
  expect(finish).toHaveBeenCalledWith(1);
});

it('says when there was sound and no word', async () => {
  const { listening, ready, microphones, told } = listens();
  await ready();
  for (let tenth = 0; tenth < 40; tenth++) {
    microphones[0]!.on.heard(new Float32Array(1_600).fill(0.1));
  }
  expect(told).toEqual(['listening', 'unheard']);
  listening.heard({ run: 1, kind: 'words', text: 'Yes', heard: 0 });
  expect(told.slice(2)).toEqual(['listening', { text: 'Yes' }]);
});

it('gives its runs other numbers than the page had before it was loaded again', async () => {
  vi.setSystemTime(1_000_000);
  const numbers: number[] = [];
  const page = (): Listening =>
    new Listening({ open: () => Promise.reject(new Error()), listen: (run) => (numbers.push(run), Promise.resolve({ kind: 'ok' })), hear: vi.fn(), finish: vi.fn(), visible: () => true, words: { fault: (fault) => fault, noMicrophone: '', notOpened: '', silence: vi.fn(), broken: vi.fn(), failed: vi.fn() } });
  const on = { state: vi.fn(), level: vi.fn(), words: vi.fn(), ended: vi.fn() };
  page().start(on);
  await vi.advanceTimersByTimeAsync(1_000);
  page().start(on);
  expect(new Set(numbers).size).toBe(2);
});
