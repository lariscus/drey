/**
 * The pluggable model endpoint of the companion evals (req-538): which
 * provider, URL and model a run talks to, and the transport. A live run takes
 * it from the environment (`DREY_EVAL_*`, see `README.md`); the wiring specs
 * pass a scripted transport, so CI never touches the network. How a host's
 * bridge reads it (today: the engine's `chat.*` keys) is the adapter's.
 */

export interface ModelEndpoint {
  /** A Drey provider id (`lmstudio`, `openai-compat`, `anthropic`, ...). */
  readonly provider: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey?: string;
  readonly maxOutputTokens?: number;
  /** The transport; when absent the global fetch, without its limits on silence. */
  readonly fetch?: typeof fetch;
}

type Env = Readonly<Record<string, string | undefined>>;

const valueOf = (env: Env, key: string): string => env[key]?.trim() ?? '';

/** `DREY_EVAL_BASE_URL` and `DREY_EVAL_MODEL` set = a live endpoint; provider defaults to an OpenAI-compatible server. */
export function endpointFromEnv(env: Env): ModelEndpoint | null {
  const baseUrl = valueOf(env, 'DREY_EVAL_BASE_URL');
  const model = valueOf(env, 'DREY_EVAL_MODEL');
  if (baseUrl === '' || model === '') {
    return null;
  }
  const provider = valueOf(env, 'DREY_EVAL_PROVIDER');
  const apiKey = valueOf(env, 'DREY_EVAL_API_KEY');
  const cap = Number(valueOf(env, 'DREY_EVAL_MAX_OUTPUT_TOKENS'));
  return {
    provider: provider === '' ? 'openai-compat' : provider,
    baseUrl,
    model,
    ...(apiKey === '' ? {} : { apiKey }),
    ...(cap > 0 ? { maxOutputTokens: cap } : {}),
  };
}
