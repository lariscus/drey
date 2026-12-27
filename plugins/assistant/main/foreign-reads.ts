/**
 * What each chat read of text from others (ADR-0152): a web page, an outside tool, a folder the owner marked. It holds
 * for the whole conversation, for the text, or an answer made of it, stays in what the model gets, also where the
 * window cut the text itself. It stands in the chat's note (`readForeign:`) before the model gets the text, so it holds
 * after a restart too; a text whose record cannot be written is kept back. A new chat starts with nothing.
 */
import { FOREIGN_UNRECORDED, type ChatNoteStore } from '../../../shared/conversation';
import { OWN_TABS_SOURCE, withForeignSources } from '../../../shared/vault-tools';

/** The reads of the chat one turn belongs to. */
export interface ForeignTurn {
  /** Every source so far, by the names the owner reads. */
  readonly sources: () => readonly string[];
  /** Adds what was read; rejects while the chat's note does not say it, and then what was read must not go on. */
  readonly note: (sources: readonly string[]) => Promise<void>;
  /** The same for what the host's tools read, which the host knows of itself. */
  readonly heard: (sources: readonly string[]) => Promise<void>;
  /** Whether something other than the host's tools brought text of the owner's web tabs, such as a chat he attached. */
  readonly broughtTabs: () => boolean;
}

/** One chat while Drey runs: a turn holds it, so it keeps its reads although the chat is renamed or deleted meanwhile. */
interface Chat {
  path: string;
  sources: readonly string[];
  /** The note does not say all of it yet. */
  unwritten: boolean;
  broughtTabs: boolean;
}

export class ForeignReads {
  private readonly chats = new Map<string, Chat>();

  constructor(
    private readonly store: Pick<ChatNoteStore, 'markForeign'>,
    private readonly log: (message: string) => void,
  ) {}

  /** The reads of `chatPath`, with what its note says (`written`). A record that failed before is tried again. */
  async turn(chatPath: string, written: readonly string[]): Promise<ForeignTurn> {
    const chat = this.chats.get(chatPath) ?? { path: chatPath, sources: [], unwritten: false, broughtTabs: false };
    this.chats.set(chatPath, chat);
    chat.sources = withForeignSources(chat.sources, written);
    if (chat.unwritten) {
      await this.record(chat);
    }
    return {
      sources: () => chat.sources,
      heard: (sources) => this.add(chat, sources),
      note: (sources) => {
        chat.broughtTabs ||= sources.includes(OWN_TABS_SOURCE);
        return this.add(chat, sources);
      },
      broughtTabs: () => chat.broughtTabs,
    };
  }

  /** The chat, or the folder of chats, is gone: another one under its path starts with nothing. */
  forget(gone: string): void {
    this.under(gone).forEach(([path]) => this.chats.delete(path));
  }

  /** The chat, or the folder of chats, has a new path. */
  follow(from: string, to: string): void {
    for (const [path, chat] of this.under(from)) {
      const moved = `${to}${path.slice(from.length)}`;
      this.chats.delete(path);
      this.chats.set(moved, Object.assign(chat, { path: moved }));
    }
  }

  private under(place: string): [string, Chat][] {
    return [...this.chats].filter(([path]) => path === place || path.startsWith(`${place}/`));
  }

  private async add(chat: Chat, sources: readonly string[]): Promise<void> {
    if (sources.length === 0) {
      return;
    }
    const now = withForeignSources(chat.sources, sources);
    chat.unwritten ||= now !== chat.sources;
    chat.sources = now;
    if (chat.unwritten && !(await this.record(chat))) {
      throw new Error(FOREIGN_UNRECORDED);
    }
  }

  /** Whether the note says it all now. Never rejects. */
  private async record(chat: Chat): Promise<boolean> {
    const { sources } = chat;
    const written = await this.store.markForeign(chat.path, sources).catch((error: unknown) => {
      this.log(`chat ${chat.path}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    });
    if (written && chat.sources === sources) {
      chat.unwritten = false;
    }
    if (!written) {
      this.log(`chat ${chat.path}: its note does not say that it read text from others, so what was read is kept back`);
    }
    return written;
  }
}
