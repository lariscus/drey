import { describe, expect, it } from 'vitest';
import { ViewRelay } from './view-tool';

/** `propose_view` waits for the desk's window: Stop ends the wait, and so does a window that starts over. */

/** What became of a call by now: its answer, its error's name, or `waiting`. */
const stateOf = (call: Promise<unknown>): Promise<unknown> =>
  Promise.race([call.catch((error: Error) => error.name), new Promise((resolve) => setTimeout(() => resolve('waiting'), 10))]);

const viewRelay = (sent: string[]) => {
  const relay = new ViewRelay((call) => sent.push(call.id));
  return { ask: (signal?: AbortSignal) => relay.check({ label: 'R', layout: {} }, signal), started: () => relay.windowStarted(), late: () => relay.settle({ id: sent[0], verdict: { ok: true } }) };
};

describe('a view call that waits for the window', () => {
  it('ends with Stop, and a late answer changes nothing', async () => {
    const sent: string[] = [];
    const relay = viewRelay(sent);
    const stop = new AbortController();
    const call = relay.ask(stop.signal);
    expect(await stateOf(call)).toBe('waiting');
    stop.abort();
    expect(await stateOf(call)).toBe('AbortError');
    relay.late();
    expect(await stateOf(call)).toBe('AbortError');
  });

  it('is not sent when the turn was stopped before', async () => {
    const sent: string[] = [];
    const stop = new AbortController();
    stop.abort();
    expect(await stateOf(viewRelay(sent).ask(stop.signal))).toBe('AbortError');
    expect(sent).toEqual([]);
  });

  it('is refused when the window starts over; the next call is answered as ever', async () => {
    const sent: string[] = [];
    const relay = viewRelay(sent);
    const call = relay.ask();
    relay.started();
    expect(await stateOf(call)).toMatchObject({ ok: false, sentence: expect.stringContaining('reloaded') as string });
    expect(await stateOf(relay.ask())).toBe('waiting');
    expect(sent).toHaveLength(2);
  });
});
