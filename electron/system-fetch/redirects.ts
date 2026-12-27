/** The next request after a redirect, as the fetch standard has it, except that a key goes to no other address. */
export interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  /** `spent`: it was a stream, and is gone. */
  readonly body: Uint8Array | 'spent' | null;
  readonly signal: AbortSignal | null;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** Every service names the header of its key otherwise: `x-api-key`, `api-key`, `X-Subscription-Token`. */
const KEY = /auth|key|token|secret|cookie|password|session/i;

export const isRedirect = (answer: Response): boolean => REDIRECTS.has(answer.status) && answer.headers.has('location');

export const carriesKey = (headers: Headers): boolean => [...headers.keys()].some((name) => KEY.test(name));

export function nextOf(sent: Sent, answer: Response): Sent {
  const to = URL.parse(answer.headers.get('location') ?? '', sent.url);
  if (to === null || !/^https?:$/.test(to.protocol)) {
    throw refused('a redirect to no address of the web');
  }
  const asGet = answer.status === 303 ? sent.method !== 'HEAD' && sent.method !== 'GET' : answer.status < 303 && sent.method === 'POST';
  const body = asGet ? null : sent.body;
  const elsewhere = to.origin !== new URL(sent.url).origin;
  if (body === 'spent' || (elsewhere && body !== null && carriesKey(sent.headers))) {
    throw refused(body === 'spent' ? 'a redirect after a body that can be sent only once' : `the server leads a request with a key to ${to.origin}`);
  }
  const headers = new Headers(sent.headers);
  for (const name of [...headers.keys()]) {
    if ((elsewhere && KEY.test(name)) || (asGet && name.startsWith('content-'))) {
      headers.delete(name);
    }
  }
  return { url: to.href, method: asGet ? 'GET' : sent.method, headers, body, signal: sent.signal };
}

const refused = (why: string): TypeError => new TypeError('fetch failed', { cause: new Error(why) });
