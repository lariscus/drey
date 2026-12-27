import { describe, expect, it, vi } from 'vitest';
import { cancelledError } from '../../shared/abort';
import type { ChatMessage, LlmChatResult } from '../../shared/llm';

vi.mock('electron', () => ({ app: {}, net: {} }));

import { LlmError } from '../llm';
import { ModelSight, type SightAsk, type SightedModel, type SightVerdict } from './model-sight';

const DAY = 24 * 60 * 60 * 1000;
const asked: SightedModel = { provider: 'openai-compat', baseUrl: 'http://x/v1/', model: 'm' };

/** The digits of a trial, by its number. */
const digitsOf = (trial: number): string => String(4711 + trial);

function world(answer: () => string | Promise<string>, over: { readonly sends?: boolean; readonly local?: boolean; readonly kept?: Record<string, SightVerdict> } = {}) {
  const requests: { readonly messages: readonly ChatMessage[]; readonly options: SightAsk & { readonly model?: string; readonly attachments: readonly unknown[] } }[] = [];
  const w = { requests, now: 100 * DAY, written: over.kept ?? {}, booked: 0 };
  const make = (): ModelSight =>
    new ModelSight({
      chat: async (messages, options): Promise<LlmChatResult> => {
        options.beforeRound?.();
        requests.push({ messages, options });
        return { text: await answer() };
      },
      isLocal: () => over.local === true,
      sends: () => over.sends !== false,
      picture: async (text) => ({ kind: 'image', mediaType: 'image/jpeg', base64: `drawn ${text}` }),
      kept: { read: async () => structuredClone(w.written), write: async (all) => void (w.written = structuredClone(all) as Record<string, SightVerdict>) },
      book: async () => void (w.booked += 1),
      digits: () => digitsOf(requests.length + 1),
      now: () => w.now,
    });
  return Object.assign(w, { make });
}

describe('whether a model sees', () => {
  it('is asked once, with four digits and nothing else, and kept over a restart', async () => {
    const w = world(() => `I see ${[...digitsOf(w.requests.length)].join(' ')}.`);
    const sight = w.make();
    expect(await Promise.all([sight.of(asked), sight.of(asked)])).toEqual([{ kind: 'sees' }, { kind: 'sees' }]);
    expect(await w.make().of({ ...asked, baseUrl: 'http://x/v1' })).toEqual({ kind: 'sees' });
    expect(w.requests).toHaveLength(1);
    expect(w.requests[0]!.messages).toEqual([{ role: 'user', content: expect.stringContaining('four digits') }]);
    expect(JSON.stringify(w.requests[0]!.messages)).not.toContain('4712');
    expect(w.requests[0]!.options).toEqual({ model: 'm', attachments: [{ kind: 'image', mediaType: 'image/jpeg', base64: 'drawn 4712' }] });
    expect(w.booked).toBe(1);
    await sight.of({ ...asked, model: 'other' });
    expect(w.requests).toHaveLength(2);
  });

  it('one misread digit is asked again with others', async () => {
    const w = world(() => (w.requests.length === 1 ? '4772' : '4713'));
    expect(await w.make().of(asked)).toEqual({ kind: 'sees' });
    expect(w.requests.map(({ options }) => options.attachments[0])).toEqual([expect.objectContaining({ base64: 'drawn 4712' }), expect.objectContaining({ base64: 'drawn 4713' })]);
    expect([w.booked, w.written]).toEqual([2, { 'openai-compat|http://x/v1|m': { sees: true, at: w.now } }]);
  });

  it('of a model on this computer it holds until the next start: another may stand there under its name', async () => {
    const w = world(() => digitsOf(w.requests.length), { local: true });
    const sight = w.make();
    expect([await sight.of(asked), await sight.of(asked), w.requests.length]).toEqual([{ kind: 'sees' }, { kind: 'sees' }, 1]);
    await w.make().of(asked);
    expect(w.requests).toHaveLength(2);
  });

  it('a stop ends the wait for the question of another turn', async () => {
    let answer: (text: string) => void = () => undefined;
    const w = world(() => new Promise<string>((resolve) => (answer = resolve)));
    const sight = w.make();
    const stop = new AbortController();
    const [one, two] = [sight.of(asked), sight.of(asked, { signal: stop.signal })];
    await vi.waitFor(() => expect(w.requests).toHaveLength(1));
    stop.abort();
    await expect(two).rejects.toMatchObject({ name: 'AbortError' });
    answer(digitsOf(1));
    expect(await one).toEqual({ kind: 'sees' });
  });

  it('wrong digits mean no, for a week', async () => {
    let answer = 'none';
    const w = world(() => (answer === 'none' ? answer : digitsOf(w.requests.length)));
    const sight = w.make();
    expect(await sight.of(asked)).toEqual({ kind: 'blind' });
    answer = '4712';
    w.now += 6 * DAY;
    expect(await sight.of(asked)).toEqual({ kind: 'blind' });
    w.now += 2 * DAY;
    expect(await sight.of(asked)).toEqual({ kind: 'sees' });
  });

  it('an endpoint that refuses the picture means no until the next start; one that refuses for another reason means nothing', async () => {
    const refusing = world(() => Promise.reject(new LlmError('http', 'HTTP 404: No endpoints found that support image input')));
    const sight = refusing.make();
    expect([await sight.of(asked), await sight.of(asked)]).toEqual([{ kind: 'blind' }, { kind: 'blind' }]);
    expect([refusing.requests.length, refusing.written]).toEqual([1, {}]);
    const busy = world(() => Promise.reject(new LlmError('http', 'HTTP 429: too many requests')));
    expect(await busy.make().of(asked)).toEqual({ kind: 'unknown', reason: 'HTTP 429: too many requests' });
    expect(busy.written).toEqual({});
  });

  it('asks nothing where the provider sends no pictures, and nothing where the connection is refused', async () => {
    const none = world(() => '4712', { sends: false });
    expect(await none.make().of(asked)).toEqual({ kind: 'blind' });
    const changed = world(() => '4712');
    const beforeRound = (): void => {
      throw new Error('the connection changed');
    };
    expect(await changed.make().of(asked, { beforeRound })).toEqual({ kind: 'unknown', reason: 'the connection changed' });
    expect([none.requests, changed.requests]).toEqual([[], []]);
  });

  it('one that waited goes on with its own request when the first asker stopped', async () => {
    let fail: (error: Error) => void = () => undefined;
    let first = true;
    const w = world(() => (first ? ((first = false), new Promise<string>((_resolve, reject) => (fail = reject))) : digitsOf(w.requests.length)));
    const sight = w.make();
    const [one, two] = [sight.of(asked), sight.of(asked)];
    await vi.waitFor(() => expect(w.requests).toHaveLength(1));
    fail(cancelledError());
    await expect(one).rejects.toMatchObject({ name: 'AbortError' });
    expect(await two).toEqual({ kind: 'sees' });
  });
});
