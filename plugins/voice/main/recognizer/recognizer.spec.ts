import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Recognizer, type RunListener } from './recognizer';
import { RecognizerCore } from './recognizer-core';
import type { RecognizerNotice } from './recognizer-words';

/** A recognizer whose process lives here and "hears" a word per sample. */
function scripted(stuck: 'load' | 'finish' | null = null) {
  const processes: { killed: boolean; exit(): void }[] = [];
  const start = () => {
    let tell = (_notice: RecognizerNotice): void => undefined;
    let gone = (): void => undefined;
    const core = new RecognizerCore(
      () => ({
        begin: () => {
          let words = '';
          return { hear: (samples) => (words = [words, ...[...samples].map((sample) => `w${sample}`)].join(' ').trim()), finish: () => `${words} end` };
        },
        tidy: () => undefined,
      }),
      (notice) => tell(notice),
    );
    const process = { killed: false, exit: () => gone() };
    processes.push(process);
    return {
      post: (command: Parameters<RecognizerCore['handle']>[0]) => queueMicrotask(() => (process.killed || stuck === 'load' || command.type === stuck ? undefined : core.handle(command))),
      onNotice: (listener: (notice: RecognizerNotice) => void) => (tell = listener),
      onExit: (listener: () => void) => (gone = listener),
      kill: () => ((process.killed = true), queueMicrotask(() => gone())),
    };
  };
  return { processes, start };
}

const listener = (): { heard: unknown[] } & RunListener => {
  const heard: unknown[] = [];
  return { heard, ready: () => heard.push('ready'), words: (text) => heard.push(text), finished: (text) => heard.push({ finished: text }), failed: (begun) => heard.push({ failed: begun }) };
};
const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('tells the words of a run while they grow, and the last ones after it was finished', async () => {
  const { start } = scripted();
  const recognizer = new Recognizer(start);
  const one = listener();
  const run = recognizer.begin('folder', 'auto', one);
  recognizer.hear(run, Float32Array.of(1));
  recognizer.hear(run, Float32Array.of(2));
  recognizer.finish(run);
  await settled();
  expect(one.heard).toEqual(['ready', 'w1', 'w1 w2', { finished: 'w1 w2 end' }]);
});

it('gives the run before its last words when another one begins', async () => {
  const { start, processes } = scripted();
  const recognizer = new Recognizer(start);
  const [one, two] = [listener(), listener()];
  recognizer.hear(recognizer.begin('folder', 'auto', one), Float32Array.of(1));
  await settled();
  recognizer.begin('folder', 'auto', two);
  await settled();
  expect(one.heard.at(-1)).toEqual({ finished: 'w1 end' });
  expect(two.heard).toEqual(['ready']);
  expect(processes).toHaveLength(1);
});

it('says so when the process ends by itself, and starts another one for the next run', async () => {
  const { start, processes } = scripted();
  const recognizer = new Recognizer(start);
  const one = listener();
  recognizer.begin('folder', 'auto', one);
  await settled();
  processes[0]!.exit();
  expect(one.heard).toEqual(['ready', { failed: true }]);
  const two = listener();
  recognizer.begin('folder', 'auto', two);
  await settled();
  expect(two.heard).toEqual(['ready']);
  expect(processes).toHaveLength(2);
});

it('gives the memory back five minutes after the last sound', async () => {
  const { start, processes } = scripted();
  const recognizer = new Recognizer(start);
  recognizer.finish(recognizer.begin('folder', 'auto', listener()));
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  expect(processes[0]!.killed).toBe(false);
  await vi.advanceTimersByTimeAsync(61_000);
  expect(processes[0]!.killed).toBe(true);
});

it('ends as broken when the last words do not come, and not while words still do', async () => {
  const { start, processes } = scripted('finish');
  const recognizer = new Recognizer(start);
  const one = listener();
  const run = recognizer.begin('folder', 'auto', one);
  await settled();
  recognizer.finish(run);
  await vi.advanceTimersByTimeAsync(9_000);
  recognizer.hear(run, Float32Array.of(1));
  await vi.advanceTimersByTimeAsync(9_000);
  expect([one.heard, processes[0]!.killed]).toEqual([['ready', 'w1'], false]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect([one.heard.at(-1), processes[0]!.killed]).toEqual([{ failed: true }, true]);
});

it('gives up a program that does not load within ninety seconds', async () => {
  const { start, processes } = scripted('load');
  const one = listener();
  new Recognizer(start).begin('folder', 'auto', one);
  await vi.advanceTimersByTimeAsync(89_000);
  expect(one.heard).toEqual([]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect([one.heard, processes[0]!.killed]).toEqual([[{ failed: false }], true]);
});

it('starts no program after it was closed', async () => {
  const { start, processes } = scripted();
  const recognizer = new Recognizer(start);
  await recognizer.close();
  const one = listener();
  recognizer.begin('folder', 'auto', one);
  expect(await recognizer.starts('folder')).toBe(false);
  expect([one.heard, processes]).toEqual([[{ failed: true }], []]);
});
