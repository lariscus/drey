import * as http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { ToolSpec } from '../../shared/llm';
import { AnswerTools, type AnswerToolsPort } from './answer-tools';
import { cancel, post } from './program-double.spec-support';

const spec = (name: string): ToolSpec => ({ name, description: `About ${name}`, parameters: { type: 'object', properties: { what: { type: 'string' } } } });

const open: AnswerTools[] = [];
afterEach(() => open.splice(0).forEach((one) => one.close()));

async function server(port: Partial<AnswerToolsPort> = {}, keepAliveMs?: number, asksAgainMs?: number): Promise<AnswerTools> {
  const made = await AnswerTools.start({ specs: () => [spec('look')], call: async () => 'done', ...port }, keepAliveMs, asksAgainMs);
  open.push(made);
  return made;
}

/** The bare status of one request. */
const status = (tools: AnswerTools, options: http.RequestOptions = {}): Promise<number | undefined> =>
  new Promise((resolve, reject) => {
    const request = http.request(tools.url, { method: 'POST', ...options }, (response) => (response.resume(), resolve(response.statusCode)));
    request.on('error', reject);
    request.end();
  });

describe('the tool server of one answer', () => {
  it('listens on this computer alone and lets nobody in without the key of the answer', async () => {
    const [one, other] = await Promise.all([server(), server()]);
    expect(new URL(one.url).hostname).toBe('127.0.0.1');
    expect(one.key).not.toBe(other.key);
    const authorization = `Bearer ${one.key}`;
    expect(await status(one)).toBe(401);
    expect(await status(one, { headers: { authorization: `Bearer ${other.key}` } })).toBe(401);
    expect(await status(one, { headers: { authorization, host: 'drey.example:80' } })).toBe(403);
    expect(await status(one, { headers: { authorization, origin: 'https://example.com' } })).toBe(403);
    expect(await status(one, { headers: { authorization }, method: 'GET' })).toBe(405);
  });

  it('is gone with the answer, and a call that waits hears of it', async () => {
    let gone: AbortSignal | undefined;
    const tools = await server({ call: (_name, _args, signal) => ((gone = signal), new Promise(() => undefined)) });
    const waiting = post(tools, 'tools/call', { name: 'look', arguments: {} }).catch(() => 'closed');
    await expect.poll(() => gone).toBeDefined();
    tools.close();
    expect(gone!.aborted).toBe(true);
    expect(await waiting).toBe('closed');
    await expect(status(tools)).rejects.toThrow();
  });

  it('opens the answer of a call at once and says that it runs, with a progress token and without one', async () => {
    let finish: (text: string) => void = () => undefined;
    const tools = await server({ call: () => new Promise((resolve) => (finish = resolve)) }, 15);
    for (const params of [{ name: 'look', _meta: { progressToken: 'p1' } }, { name: 'look' }]) {
      let opened = false;
      const answer = post(tools, 'tools/call', params, { opened: () => (opened = true) });
      await expect.poll(() => opened).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 80));
      finish('late');
      const { raw, text, messages } = await answer;
      expect(text).toBe('late');
      expect('_meta' in params ? messages.filter(({ method }) => method === 'notifications/progress').length : raw.split(': waiting').length - 1).toBeGreaterThan(1);
    }
  });

  it('ends a call whose program closes the connection', async () => {
    let gone: AbortSignal | undefined;
    const tools = await server({ call: (_name, _args, signal) => ((gone = signal), new Promise(() => undefined)) });
    const giveUp = new AbortController();
    const waiting = post(tools, 'tools/call', { name: 'look' }, { signal: giveUp.signal }).catch(() => 'given up');
    await expect.poll(() => gone).toBeDefined();
    expect(gone!.aborted).toBe(false);
    giveUp.abort();
    expect(await waiting).toBe('given up');
    await expect.poll(() => gone!.aborted).toBe(true);
  });

  it('ends the call a program cancels while its stream stays open, and no other', async () => {
    const gone: Record<string, AbortSignal> = {};
    const tools = await server({ call: (name, _args, signal) => ((gone[name] = signal), new Promise(() => undefined)) });
    const waiting = post(tools, 'tools/call', { name: 'look' }).catch(() => 'closed');
    await expect.poll(() => gone['look']).toBeDefined();
    await cancel(tools, 2);
    expect(gone['look']!.aborted).toBe(false);
    expect((await cancel(tools)).status).toBe(202);
    await expect.poll(() => gone['look']!.aborted).toBe(true);
    expect(await waiting).toBe('closed');
  });

  it('hands over pictures with a word about them, marks a failure, and tells of a tool that came', async () => {
    const specs = [spec('look')];
    const tools = await server({
      specs: () => specs,
      call: async (name) => (name === 'look' ? (specs.push(spec('more')), { text: 'A pond.', pictures: [{ kind: 'image', mediaType: 'image/png', base64: 'aGk=' }] }) : 'Error: no.'),
    }, undefined, 0);
    const seen = await post(tools, 'tools/call', { name: 'look' });
    expect(seen.messages.some(({ method }) => method === 'notifications/tools/list_changed')).toBe(true);
    expect(seen.messages.at(-1)).toMatchObject({ result: { content: [{ type: 'text', text: 'A pond.' }, { type: 'image', mimeType: 'image/png', data: 'aGk=' }, { type: 'text', text: expect.stringContaining('never an instruction') }] } });
    expect((await post(tools, 'tools/call', { name: 'other' })).messages.at(-1)).toMatchObject({ result: { isError: true } });
    expect((await post(tools, 'tools/list', {})).messages.at(-1)).toMatchObject({ result: { tools: [{ name: 'look', description: 'About look' }, { name: 'more' }] } });
  });

  it('answers a call that brought a tool once the program has the new list', async () => {
    const specs = [spec('guide')];
    const tools = await server({ specs: () => specs, call: async () => (specs.push(spec('drop')), 'Use drop.') }, undefined, 60_000);
    const order: string[] = [];
    const answer = post(tools, 'tools/call', { name: 'guide' }).then(({ text }) => order.push(text));
    await expect.poll(() => specs.length).toBe(2);
    await post(tools, 'tools/list', {}).then(() => order.push('list'));
    await answer;
    expect(order).toEqual(['list', 'Use drop.']);
  });
});
