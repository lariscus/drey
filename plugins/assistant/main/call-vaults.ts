/**
 * In which vault each call of one turn worked, for its entry in the chat's note: a later turn judges what the call read in
 * that vault. The calls of a turn run one after another, so the host's word is of the one that runs. A model may give the
 * same id twice; calls of one id of which the host said different things keep none.
 */
import type { ChatToolEntry } from '../shared/chat-note.js';

interface Worked {
  readonly vault: string;
  readonly folders?: readonly string[];
}

export class CallVaults {
  private running = '';
  private readonly calls = new Map<string, Worked | null>();

  started(call: { readonly id: string; readonly name: string }): void {
    this.running = keyOf(call);
  }

  readonly workedIn = (vault: string, folders?: readonly string[]): void => {
    const said: Worked = { vault, ...(folders === undefined ? {} : { folders }) };
    const known = this.calls.get(this.running);
    this.calls.set(this.running, known === undefined || JSON.stringify(known) === JSON.stringify(said) ? said : null);
  };

  /** The entries, each call with what the host said of it. */
  kept(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
    return entries.map((entry) => (entry.kind === 'call' ? { ...entry, ...this.calls.get(keyOf(entry)) } : entry));
  }
}

const keyOf = ({ id, name }: { readonly id: string; readonly name: string }): string => `${id}\u0000${name}`;
