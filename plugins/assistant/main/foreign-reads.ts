/**
 * What each chat read of text from others (ADR-0152): a web page, an outside tool, a folder the owner marked. It holds
 * for the whole conversation, for the text, or an answer made of it, stays in what the model gets, also where the
 * window cut the text itself. It stands in the chat's note (`readForeign:`), so it holds after a restart too; where the
 * note cannot take it, the chat keeps it here for as long as Drey runs. A new chat starts with nothing.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import { withForeignSources } from '../../../shared/vault-tools';

/** The reads of the chat one turn belongs to. */
export interface ForeignTurn {
  /** Every source so far, by the names the owner reads. */
  readonly sources: () => readonly string[];
  /** Adds what was read; resolves once the note was tried. Never rejects. */
  readonly note: (sources: readonly string[]) => Promise<void>;
}

export class ForeignReads {
  private readonly chats = new Map<string, readonly string[]>();

  constructor(
    private readonly store: Pick<ChatNoteStore, 'markForeign'>,
    private readonly log: (message: string) => void,
  ) {}

  /** The reads of `chatPath`, with what its note says (`written`). */
  turn(chatPath: string, written: readonly string[]): ForeignTurn {
    this.chats.set(chatPath, withForeignSources(this.of(chatPath), written));
    return { sources: () => this.of(chatPath), note: (sources) => this.add(chatPath, sources) };
  }

  /** A new chat whose first turn failed is gone, and what it read with it. */
  forget(chatPath: string): void {
    this.chats.delete(chatPath);
  }

  /** The chat, or the folder of chats, has a new path; the old one stays, for the turn that still runs under it. */
  follow(from: string, to: string): void {
    for (const [path, sources] of [...this.chats].filter(([one]) => one === from || one.startsWith(`${from}/`))) {
      const moved = `${to}${path.slice(from.length)}`;
      this.chats.set(moved, withForeignSources(this.of(moved), sources));
    }
  }

  private of(chatPath: string): readonly string[] {
    return this.chats.get(chatPath) ?? [];
  }

  private async add(chatPath: string, sources: readonly string[]): Promise<void> {
    const before = this.of(chatPath);
    const now = withForeignSources(before, sources);
    if (now === before) {
      return;
    }
    this.chats.set(chatPath, now);
    const written = await this.store.markForeign(chatPath, now).catch((error: unknown) => {
      this.log(`chat ${chatPath}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    });
    if (!written) {
      this.log(`chat ${chatPath}: its note does not say that it read text from others; it is kept until Drey ends`);
    }
  }
}
