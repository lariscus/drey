import { describe, expect, it } from 'vitest';
import { createAnthropicEventSink, createOpenAiChunkSink } from './stream-assembly';
import { StreamFailure, reportedError } from './stream-failure';

/** What of a stream is its failure: an error the endpoint reports in it, or an end nobody announced. */
describe('the error a payload carries', () => {
  it.each([
    ['the OpenAI shape', { error: { message: 'Overloaded', code: 502 } }, 'Overloaded'],
    ['a plain text', { error: 'Overloaded' }, 'Overloaded'],
    ['the Anthropic event', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 'Overloaded'],
    ['a type without words', { type: 'error', error: { type: 'overloaded_error' } }, 'overloaded_error'],
    ['an event that says nothing', { type: 'error' }, ''],
    ['an unknown shape', { error: { code: 7 } }, '{"code":7}'],
  ])('is read from %s', (_name, payload, words) => {
    expect(reportedError(payload)).toBe(words);
  });

  it.each([null, 'error', {}, { error: null }, { error: {} }, { error: '' }, { choices: [] }, { type: 'ping' }])('is none in %j', (payload) => {
    expect(reportedError(payload)).toBeNull();
  });
});

describe.each([
  ['OpenAI', createOpenAiChunkSink, { choices: [{ delta: { content: 'Half' } }] }, [{ choices: [{ delta: {}, finish_reason: 'stop' }] }]],
  ['Anthropic', createAnthropicEventSink, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } }, [{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]],
] as const)('the %s sink', (_name, make, words, ends) => {
  it('throws the error a frame reports', () => {
    const sink = make();
    sink.push(words);
    expect(() => sink.push({ error: { message: 'Overloaded' } })).toThrow(StreamFailure);
    expect(sink.result().text).toBe('Half');
  });

  it('is unfinished until the answer says that it is over', () => {
    const sink = make();
    sink.push(words);
    expect(() => sink.assertEnded()).toThrow(expect.objectContaining({ kind: 'unfinished' }));
    sink.end();
    expect(() => sink.assertEnded()).not.toThrow();
  });

  it('takes a stop reason, or the end event, as the end', () => {
    for (const end of ends) {
      const sink = make();
      sink.push(end);
      expect(() => sink.assertEnded()).not.toThrow();
    }
  });
});

it('a choice that finished with an error is one (OpenRouter)', () => {
  expect(() => createOpenAiChunkSink().push({ choices: [{ delta: {}, finish_reason: 'error' }] })).toThrow(expect.objectContaining({ kind: 'reported' }));
});
