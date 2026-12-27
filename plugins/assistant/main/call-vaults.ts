/**
 * In which vault each call of one turn worked, for its entry in the chat's note: a later turn judges what the call read in
 * that vault. The calls of a turn run one after another, so the host's word is of the one that runs. A model may give the
 * same id twice; calls of one id that worked in different vaults keep none.
 */
import type { ChatToolEntry } from '../shared/chat-note.js';

export class CallVaults {
  private running = '';
  private readonly vaults = new Map<string, string | null>();

  started(call: { readonly id: string; readonly name: string }): void {
    this.running = keyOf(call);
  }

  readonly workedIn = (vaultId: string): void => {
    const known = this.vaults.get(this.running);
    this.vaults.set(this.running, known === undefined || known === vaultId ? vaultId : null);
  };

  /** The entries, each call with its vault. */
  kept(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
    return entries.map((entry) => {
      const vault = entry.kind === 'call' ? (this.vaults.get(keyOf(entry)) ?? null) : null;
      return vault === null ? entry : { ...entry, vault };
    });
  }
}

const keyOf = ({ id, name }: { readonly id: string; readonly name: string }): string => `${id}\u0000${name}`;
