/**
 * Whether a model call stays on this computer: the local OpenAI-compatible presets on a loopback address. This
 * decides cost (a local model is free, `budget-service`, `title-service`) and what a turn's manifest records, and
 * it seeds the flag *May read private folders* once for a connection stored before the flag existed
 * (`normalizeLlm`). It never decides access: since req-1007 only the owner's flag does (`readsPrivate`,
 * `shared/vault-tools/access.ts`).
 *
 * Fails shut: an address that does not read is not local. A model id ending in `:cloud` or `-cloud` (Ollama's cloud
 * models, served through the local daemon) is hosted, whatever the address. A proxy that listens on a loopback
 * address and forwards elsewhere still counts as local — Drey cannot see past the address.
 */

/** A model id that names a hosted model behind a local daemon (`gpt-oss:120b-cloud`, `qwen3-coder:cloud`). */
export const CLOUD_MODEL_ID = /[:-]cloud$/i;

/** `localhost.` (the root's dot), and `0.0.0.0`, which a local server listening everywhere is reached by. */
const LOOPBACK = new Set(['localhost', 'localhost.', '127.0.0.1', '[::1]', '::1', '0.0.0.0']);

/** IPv4 loopback, also mapped into IPv6 (`[::ffff:127.0.0.1]`, which the URL parser writes as `[::ffff:7f00:1]`). */
const LOOPBACK_V4 = /^127\.\d+\.\d+\.\d+$/;
const LOOPBACK_MAPPED = /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/;

/** Whether a URL's host is this computer. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return LOOPBACK.has(host) || LOOPBACK_V4.test(host) || LOOPBACK_MAPPED.test(host);
}

export function isLocalEndpoint(provider: string | undefined | null, baseUrl: string | undefined | null, model: string | null | undefined): boolean {
  if ((provider !== 'lmstudio' && provider !== 'openai-compat') || CLOUD_MODEL_ID.test(model ?? '')) {
    return false;
  }
  try {
    // A URL without an http(s) scheme stays hosted (`localhost:1234` parses as the scheme `localhost:`).
    const url = new URL(baseUrl ?? '');
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}
