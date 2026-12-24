/**
 * What identifies where a request to the model goes: the provider, its address, the model, and the owner's flag *May
 * read private folders* on it (ADR-0141). What a turn may carry is judged for one connection; whoever prepares a turn
 * compares the key before the call, because Settings may have changed meanwhile.
 */
export interface ConnectionIdentity {
  readonly provider?: string | null;
  readonly baseUrl?: string | null;
  readonly model?: string | null;
  readonly mayReadPrivate?: boolean | null;
}

export function connectionKey(connection: ConnectionIdentity): string {
  return JSON.stringify([connection.provider ?? null, connection.baseUrl ?? null, connection.model ?? null, connection.mayReadPrivate === true]);
}
