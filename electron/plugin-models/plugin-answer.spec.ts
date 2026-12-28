import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { partialOf, type ToolSpec } from '../../shared/llm';
import type { ModelEvent, ModelRequest, ModelSource } from '../../shared/plugin-api';
import type { LlmChatOptions } from '../llm';
import { ModelSources, PluginModelClient } from './index';
import { MODEL, call, post, says, sourceOf } from './program-double.spec-support';

const LOOK: ToolSpec = { name: 'look', description: 'Looks.', parameters: { type: 'object', properties: { at: { type: 'string' } }, required: ['at'] } };
const never = (signal?: AbortSignal): Promise<never> => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('stopped'))));

function world(source: ModelSource, model = 'm') {
  const sources = new ModelSources(() => undefined);
  const off = sources.register('demo', source);
  const config = { get: () => ({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, pluginModel: { source: 'demo', model, name: 'M 1 · Demo' } } }) };
  const client = new PluginModelClient(config, sources);
  return { off, client, ask: (options: LlmChatOptions = {}) => client.chat([{ role: 'system', content: 'You are Pia.' }, { role: 'user', content: 'Before.' }, { role: 'assistant', content: 'Yes.' }, { role: 'user', content: 'Now?' }], options) };
}

describe('an answer of a model a plugin brings', () => {
  it('sends the history anew, and gives back text, thoughts, usage and the calls of each reply', async () => {
    const source = sourceOf(async function* ({ tools }): AsyncGenerator<ModelEvent> {
      yield { kind: 'reasoning', text: 'Hm.' };
      yield { kind: 'text', text: 'I look.' };
      const heard = await call(tools, 'look', { at: 'pond' });
      yield { kind: 'usage', usage: { inputTokens: 10, outputTokens: 2 } };
      yield { kind: 'text', text: `There is ${heard}.` };
      yield { kind: 'usage', usage: { inputTokens: 20, outputTokens: 3 } };
      yield { kind: 'end' };
    });
    const [onDelta, onToolEvent] = [vi.fn(), vi.fn()];
    const result = await world(source).ask({ effort: 'medium', maxOutputTokens: 900, tools: [LOOK], onToolCall: async (_name, args) => `a frog at ${args}`, onDelta, onToolEvent, attachments: [{ kind: 'pdf', mediaType: 'application/pdf', base64: 'JVBE' }] });
    expect(source.got[0]).toMatchObject({ model: 'm', system: 'You are Pia.', prompt: 'User: Before.\n\nAssistant: Yes.\n\nUser: Now?', maxOutputTokens: 900, attachments: [{ kind: 'pdf' }], tools: { names: ['look'] } });
    // A level the model does not take is left out.
    expect(source.got[0]).not.toHaveProperty('effort');
    expect(result).toEqual({
      text: 'There is a frog at {"at":"pond"}.',
      reasoning: 'Hm.',
      usage: { inputTokens: 30, outputTokens: 5, rounds: 2 },
      toolTrace: [
        { role: 'assistant', content: 'I look.', tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'look', arguments: '{"at":"pond"}' } }] },
        { role: 'tool', tool_call_id: 'call-1', content: 'a frog at {"at":"pond"}' },
      ],
    });
    expect(onDelta.mock.calls.flat()).toEqual(['I look.', 'There is a frog at {"at":"pond"}.']);
    expect(onToolEvent.mock.calls.map(([event]) => event.phase)).toEqual(['start', 'end']);
  });

  it('checks a call as the tool loop does, and has no server where there is no tool', async () => {
    const run = vi.fn(async () => 'ok');
    const source = sourceOf(async function* ({ tools }) {
      yield* says(tools === null ? 'none' : `${await call(tools, 'delete_all')} ${await call(tools, 'look')}`);
    });
    const { ask } = world(source);
    expect((await ask({ tools: [LOOK], onToolCall: run })).text).toMatch(/Error: .*delete_all.* needs the argument "at"/s);
    expect(run).not.toHaveBeenCalled();
    expect((await ask()).text).toBe('none');
  });

  it('asks the caller before the start and before each answer of a tool goes out', async () => {
    const heard: string[] = [];
    const source = sourceOf(async function* ({ tools }) {
      heard.push(await call(tools, 'look', { at: 'secret' }).catch(() => 'nothing'));
      yield* says('x');
    });
    const { ask } = world(source);
    const refuse = (at: number): (() => void) => () => {
      if (--at === 0) {
        throw new Error('The connection changed.');
      }
    };
    const options = { tools: [LOOK], onToolCall: async () => 'private text' };
    await expect(ask({ ...options, beforeRound: refuse(1) })).rejects.toThrow('The connection changed.');
    expect(source.got).toEqual([]);
    await expect(ask({ ...options, beforeRound: refuse(2) })).rejects.toThrow('The connection changed.');
    await expect.poll(() => heard).toEqual(['nothing']);
    expect(source.got[0]!.signal.aborted).toBe(true);
  });

  it('stops at once, asks the program to end, and keeps what was done so far', async () => {
    const stop = new AbortController();
    const source = sourceOf(async function* ({ tools, signal }) {
      await call(tools, 'look', { at: 'pond' });
      yield { kind: 'text', text: 'Half' };
      stop.abort();
      await never(signal);
    });
    const failed = await world(source).ask({ tools: [LOOK], onToolCall: async () => 'frog', signal: stop.signal }).catch((error: unknown) => error);
    expect(failed).toMatchObject({ name: 'AbortError' });
    expect(partialOf(failed)?.toolTrace).toHaveLength(2);
    expect(source.got[0]!.signal.aborted).toBe(true);
    await expect(post(source.got[0]!.tools!, 'tools/list', {})).rejects.toThrow();
  });

  it('ends with the plugin, on a refusal of the account, and where the stream breaks off', async () => {
    const waits = world(sourceOf(({ signal }) => (async function* (): AsyncGenerator<ModelEvent> { yield await never(signal); })()));
    const waiting = waits.ask();
    waits.off();
    await expect(waiting).rejects.toThrow('Demo was switched off');
    await expect(waits.ask()).rejects.toMatchObject({ code: 'unsupported' });
    await expect(world(sourceOf(async function* () { yield { kind: 'refused', reason: 'Used up until 14:00.' }; })).ask()).rejects.toMatchObject({ code: 'refused', message: 'Used up until 14:00.' });
    await expect(world(sourceOf(async function* () { yield { kind: 'text', text: 'Half' }; })).ask()).rejects.toThrow('ended before the answer was complete');
  });

  it('says why a model cannot be used, and never takes another one', async () => {
    const source = sourceOf(async function* () { yield* says('x'); }, { models: () => [{ ...MODEL, unavailable: 'Not signed in.' }] });
    await expect(world(source).ask()).rejects.toThrow('Not signed in.');
    await expect(world(source, 'gone').ask()).rejects.toThrow('M 1 · Demo');
    expect(source.got).toEqual([]);
  });

  it('holds the rounds of the user, tells the program once, and ends one that goes on', async () => {
    const told: string[] = [];
    const source = sourceOf(async function* ({ tools }) {
      for (let at = 0; at < 5; at++) {
        yield { kind: 'step' };
        told.push(await call(tools, 'look', { at: `${at}` }));
      }
    });
    const run = vi.fn(async () => 'frog');
    const result = await world(source).ask({ tools: [LOOK], onToolCall: run, maxToolRounds: 2 });
    expect(run).toHaveBeenCalledTimes(2);
    expect(told).toHaveLength(3);
    expect(told[2]).toMatch(/^Error: /);
    expect(result).toMatchObject({ text: '', toolBudgetExhausted: true });
  });

  it('holds the rounds of the user also where the plugin never says that a reply begins', async () => {
    const run = vi.fn(async () => 'frog');
    const told: string[] = [];
    const source = sourceOf(async function* ({ tools }) {
      for (let at = 0; at < 60; at++) {
        told.push(await call(tools, 'look', { at: `${at}` }));
      }
      yield* says('x');
    });
    const result = await world(source).ask({ tools: [LOOK], onToolCall: run, maxToolRounds: 3 });
    expect(run).toHaveBeenCalledTimes(3);
    expect(told).toHaveLength(6);
    expect(result).toMatchObject({ text: '', toolBudgetExhausted: true });
  });

  it('a step says that the calls before it were one reply, however fast each was answered', async () => {
    const run = vi.fn(async () => 'frog');
    const source = sourceOf(async function* ({ tools }) {
      for (const reply of ['a', 'b']) {
        yield { kind: 'step' };
        for (let at = 0; at < 5; at++) {
          await call(tools, 'look', { at: `${reply}${at}` });
        }
      }
      yield { kind: 'step' };
      yield* says('Ten frogs.');
    });
    const result = await world(source).ask({ tools: [LOOK], onToolCall: run, maxToolRounds: 7 });
    expect(run).toHaveBeenCalledTimes(10);
    expect(result.text).toBe('Ten frogs.');
    expect(result).not.toHaveProperty('toolBudgetExhausted');
  });

  it('calls that come together are one round, and a program that heard of the end can still say its words', async () => {
    const run = vi.fn(async () => (await new Promise((resolve) => setTimeout(resolve, 40)), 'frog'));
    const source = sourceOf(async function* ({ tools }) {
      await Promise.all(['a', 'b', 'c'].map((at) => call(tools, 'look', { at })));
      await call(tools, 'look', { at: 'd' });
      yield* says('Three frogs.');
    });
    const result = await world(source).ask({ tools: [LOOK], onToolCall: run, maxToolRounds: 1 });
    expect(run).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ text: 'Three frogs.', toolBudgetExhausted: true });
  });

  it('words after a call without an answer are the answer', async () => {
    const source = sourceOf(async function* ({ tools }) {
      void call(tools, 'look', { at: 'pond' }).catch(() => '');
      await new Promise((resolve) => setTimeout(resolve, 40));
      yield* says('I could not look.');
    });
    const result = await world(source).ask({ tools: [LOOK], onToolCall: (_name, _args, signal) => never(signal) });
    expect(result).toMatchObject({ text: 'I could not look.', toolTrace: [{ content: null }, { content: expect.stringContaining('given up') }] });
  });

  it('nothing leaves Drey when the plugin goes while the server starts', async () => {
    const source = sourceOf(async function* () { yield* says('x'); });
    const { ask, off } = world(source);
    const answer = ask({ tools: [LOOK], onToolCall: async () => '' });
    off();
    await expect(answer).rejects.toThrow('Demo was switched off');
    expect(source.got).toEqual([]);
  });

  it('leaves out what has the wrong type', async () => {
    const events: unknown[] = [null, { kind: 'text' }, { kind: 'reasoning', text: 7 }, { kind: 'usage', usage: { inputTokens: '10', outputTokens: 2 } }, { kind: 'usage' }, { kind: 'news' }, { kind: 'text', text: 'Yes.' }, { kind: 'end', cut: 'x' }];
    const source = sourceOf(async function* () { yield* events as ModelEvent[]; });
    expect(await world(source).ask()).toEqual({ text: 'Yes.', usage: { outputTokens: 2, rounds: 1 } });
  });

  it('a tool that ends the turn is the answer', async () => {
    const source = sourceOf(async function* ({ tools }) {
      yield { kind: 'text', text: 'I hand it over.' };
      await call(tools, 'look', { at: 'crew' });
      yield* says('More words.');
    });
    expect((await world(source).ask({ tools: [LOOK], onToolCall: async () => 'Crew has it.', finalTools: ['look'] })).text).toBe('Crew has it.');
  });

  it('two answers at once have a server each, and one ends without the other', async () => {
    const source = sourceOf(async function* ({ tools, signal }: ModelRequest) {
      yield* says(await call(tools, 'look', { at: 'x' }, signal));
    });
    const { ask } = world(source);
    const first = new AbortController();
    let finish: (text: string) => void = () => undefined;
    const second = new Promise<string>((resolve) => (finish = resolve));
    const one = ask({ tools: [LOOK], onToolCall: (_name, _args, signal) => never(signal), signal: first.signal });
    const two = ask({ tools: [LOOK], onToolCall: () => second });
    await expect.poll(() => source.got.length).toBe(2);
    const [a, b] = source.got.map(({ tools }) => tools!);
    expect([a!.key === b!.key, a!.url === b!.url]).toEqual([false, false]);
    first.abort();
    await expect(one).rejects.toMatchObject({ name: 'AbortError' });
    finish('still here');
    expect((await two).text).toBe('still here');
  });
});
