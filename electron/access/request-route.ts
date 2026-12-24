/**
 * M3 of the one read point's review (ADR-0141): the reader of a request is decided once, when it starts — the
 * connection's flag with the model it picked — and the request stays on that connection. Settings are read again by
 * every round of a provider (`llm-router.ts`, the providers' endpoint and model), so a request judged with the flag
 * could otherwise go on to another connection, or another model, when Settings change while it runs. A
 * {@link RequestRoute} remembers what the request was judged on and refuses a round that would leave it.
 */
import { modelOfCall } from '../llm';
import { connectionKey } from '../../shared/config/connection-key';
import type { PrivateReach } from '../../shared/vault-tools';

/** The connection as Settings hold it now: what the route compares, and the flag. */
export interface ConnectionView extends PrivateReach {
  readonly provider?: string | null;
  readonly baseUrl?: string | null;
}

/** The message of a request refused because its connection changed in Settings while it ran. */
export const ROUTE_CHANGED = 'The model connection changed in Settings while this request was running, so it was stopped before it reached the new connection. Send it again.';

/** What identifies where a request goes: the provider, its address, the model, and the owner's flag on it. */
export function routeKey(connection: ConnectionView, model?: string | null): string {
  return connectionKey({ ...connection, model: modelOfCall(model, connection.model) });
}

/** What a request carries of its reader: rule 1's flag, and the check that it still goes where it was judged. */
export interface RequestReader {
  readonly readsPrivate: boolean;
  /** Throws {@link ROUTE_CHANGED} when the request would leave the connection it was judged on. */
  check(): void;
}

export class RequestRoute implements RequestReader {
  constructor(
    /** Rule 1's reader of the request, decided at its start. */
    readonly readsPrivate: boolean,
    private readonly key: string,
    private readonly now: () => string,
  ) {}

  /** Whether the request would still go where it was judged. */
  holds(): boolean {
    return this.now() === this.key;
  }

  /** Throws {@link ROUTE_CHANGED} when the request would leave the connection it was judged on. */
  check(): void {
    if (!this.holds()) {
      throw new Error(ROUTE_CHANGED);
    }
  }
}
