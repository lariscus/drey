import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import { messageOf } from './service-types';

/** An answer of the control port; `status` is null when nobody answered. */
export interface CallReply {
  readonly ok: boolean;
  readonly status: number | null;
  readonly error: string;
}

/** What the service does at once, the start with Windows in it. */
const CALL_MS = 30_000;
/** Above what the parts have for a handover that one of them breaks off (`PART_LIMITS_MS`: 15, 120 and 90 s). */
export const HANDOVER_CALL_MS = 240_000;
/** Above what a part has to stop. */
export const COMPONENT_CALL_MS = 150_000;

/** One `POST` on the loopback control port of the service, with the token of its lock. */
export async function callService(service: Pick<ServiceLock, 'port' | 'token'>, route: string, body: unknown = {}, limitMs = CALL_MS): Promise<CallReply> {
  try {
    const reply = await fetch(`http://127.0.0.1:${service.port}${route}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${service.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(limitMs),
    });
    const { error } = (await reply.json().catch(() => ({}))) as { error?: unknown };
    return { ok: reply.ok, status: reply.status, error: typeof error === 'string' ? error : reply.ok ? '' : `the service answered ${reply.status}` };
  } catch (error) {
    const late = error instanceof Error && error.name === 'TimeoutError';
    return { ok: false, status: null, error: late ? `Drey Service did not answer within ${limitMs / 1000} s` : messageOf(error) };
  }
}

/** The answer to a `GET`; null when nobody answered in time, or the service does not know the route. */
export async function readService<T>(service: Pick<ServiceLock, 'port' | 'token'>, route: string, limitMs: number): Promise<T | null> {
  try {
    const reply = await fetch(`http://127.0.0.1:${service.port}${route}`, { headers: { authorization: `Bearer ${service.token}` }, signal: AbortSignal.timeout(limitMs) });
    return reply.ok ? ((await reply.json()) as T) : null;
  } catch {
    return null;
  }
}
