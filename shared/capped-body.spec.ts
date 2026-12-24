import { describe, expect, it } from 'vitest';
import { cappedBody } from './capped-body';

/** A body that never ends, as far as its reader is concerned; `sent` counts the chunks that were asked for. */
function endless(chunk: number): { response: Response; sent: () => number; cancelled: () => boolean } {
  let sent = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      sent += 1;
      controller.enqueue(new Uint8Array(chunk));
    },
    cancel: () => {
      cancelled = true;
    },
  });
  return { response: new Response(body), sent: () => sent, cancelled: () => cancelled };
}

describe('cappedBody', () => {
  it('stops a body without a length at the limit and lets go of the connection', async () => {
    const { response, sent, cancelled } = endless(1000);

    expect(await cappedBody(response, 5000)).toBeNull();
    expect(sent()).toBeLessThan(10);
    expect(cancelled()).toBe(true);
  });

  it('reads nothing of a body whose length says it is too long', async () => {
    const { response, sent } = endless(1000);
    response.headers.set('content-length', '5001');

    expect(await cappedBody(response, 5000)).toBeNull();
    expect(sent()).toBeLessThan(2);
  });

  it('gives a body up to the limit whole, and an empty one empty', async () => {
    expect(await cappedBody(new Response('abcde'), 5)).toEqual(new TextEncoder().encode('abcde'));
    expect(await cappedBody(new Response(null), 5)).toEqual(new Uint8Array());
  });
});
