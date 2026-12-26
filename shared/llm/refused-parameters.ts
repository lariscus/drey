import type { EffortLevel } from './effort';

/** The optional parameters of one `/chat/completions` request, as they go on the wire. */
export interface OptionalParameters {
  readonly temperature?: number;
  readonly max_tokens?: number;
  readonly max_completion_tokens?: number;
  readonly reasoning_effort?: EffortLevel;
}

/** What an endpoint takes for one model: the name of the output limit (null: none), and whether a temperature and an effort level. */
interface Accepted {
  readonly limit: 'max_tokens' | 'max_completion_tokens' | null;
  readonly temperature: boolean;
  readonly effort: boolean;
}

/** What a request asks for: its output limit, and a temperature and an effort level where the caller sets one. */
export interface AskedParameters {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly effort?: EffortLevel;
}

/** One answer over HTTP; `text` is needed only of a 400. */
export interface ParameterReply {
  readonly status: number;
  readonly text: string;
}

/** Sends a body with the parameters in the form the endpoint takes, once more after each refusal of one. */
export type ParameterSender = <R extends ParameterReply>(body: Readonly<Record<string, unknown>>, post: (body: string) => Promise<R>) => Promise<R>;

const EVERYTHING: Accepted = { limit: 'max_tokens', temperature: true, effort: true };

/** A refusal of the parameter itself, unlike one of its value ("max_tokens is too large"). */
const NOT_TAKEN = /unsupported|not supported|not support|unrecogni[sz]ed|unknown|unexpected|not permitted|not allowed|deprecated/i;

/**
 * The parameters some models of this dialect refuse with HTTP 400: OpenAI's reasoning models take the output limit
 * only as `max_completion_tokens`, and no temperature but their own; others take no `reasoning_effort`. The request then goes once more in the form the
 * endpoint takes. What worked is kept per endpoint and model for as long as this object lives, so later calls start
 * with it. Drey's own chat and the service's (Pia) ask through it.
 */
export class RefusedParameters {
  private readonly known = new Map<string, Accepted>();

  /** Whether an effort level reaches `model`: true until the endpoint refused it. */
  takesEffort(baseUrl: string, model: string): boolean {
    return (this.known.get(keyOf(baseUrl, model)) ?? EVERYTHING).effort;
  }

  /** One call's sender: what a round learned holds for the rounds after it. */
  forCall(baseUrl: string, options: AskedParameters): ParameterSender {
    let learned: Accepted | null = null;
    return async (body, post) => {
      const key = keyOf(baseUrl, body['model']);
      let accepted = learned ?? this.known.get(key) ?? EVERYTHING;
      for (;;) {
        const sent = parametersOf(accepted, options);
        const reply = await post(JSON.stringify({ ...body, ...sent }));
        const next = reply.status === 400 ? withoutRefused(accepted, sent, reply.text) : null;
        if (next === null) {
          if (learned !== null && reply.status >= 200 && reply.status < 300) {
            this.known.set(key, learned);
          }
          return reply;
        }
        accepted = learned = next;
      }
    };
  }
}

const keyOf = (baseUrl: string, model: unknown): string => JSON.stringify([baseUrl, model]);

function parametersOf(accepted: Accepted, options: AskedParameters): OptionalParameters {
  return {
    ...(accepted.temperature && options.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(accepted.limit === null || options.maxOutputTokens === undefined ? {} : { [accepted.limit]: options.maxOutputTokens }),
    ...(accepted.effort && options.effort !== undefined ? { reasoning_effort: options.effort } : {}),
  };
}

/** What is left to try after a 400, or null when it is about something else. Every step takes one away, so it ends. */
function withoutRefused(accepted: Accepted, sent: OptionalParameters, detail: string): Accepted | null {
  const notTaken = NOT_TAKEN.test(detail);
  if (sent.max_tokens !== undefined && (detail.includes('max_completion_tokens') || (notTaken && detail.includes('max_tokens')))) {
    return { ...accepted, limit: 'max_completion_tokens' };
  }
  if (sent.max_completion_tokens !== undefined && notTaken && /max_(completion_)?tokens/.test(detail)) {
    return { ...accepted, limit: null };
  }
  if (sent.temperature !== undefined && notTaken && /temperature/i.test(detail)) {
    return { ...accepted, temperature: false };
  }
  if (sent.reasoning_effort !== undefined && /reasoning[ _.]?effort/i.test(detail)) {
    return { ...accepted, effort: false };
  }
  return null;
}
