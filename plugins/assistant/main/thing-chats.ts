/**
 * The chats that belong to a thing of an ability (ADR-0204): which of them have something that waits for the owner, for
 * the plugin's own list, and the way from there into the chat. Kept in memory and read again where a chat's note changed.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import { isUnasked, thingOfKey } from '../../../shared/conversation';
import type { AbilityChats, VaultChangeEvent } from '../../../shared/plugin-api';
import { isChatNotePath } from '../../../shared/structural-folders';
import type { ThingRef } from '../shared/ability-card.js';
import type { ChatNoteTurn } from '../shared/chat-note.js';

export interface ThingChatsDeps {
  readonly store: Pick<ChatNoteStore, 'list' | 'read'>;
  /** The chats folder of the workspace in front and its vault; null: none is open. */
  readonly home: () => Promise<{ readonly vaultId: string; readonly chatsDir: string } | null>;
  /** Shows the thing's chat in a window. */
  readonly show: (windowId: number, thing: ThingRef) => void;
  /** Shows the chat of the day in a window. */
  readonly showDay: (windowId: number) => void;
}

/** Whether something in the chat waits for his answer: a card, a report without a place, a question nothing followed. */
export function waitsForOwner(turns: readonly Pick<ChatNoteTurn, 'role' | 'tool' | 'meta'>[]): boolean {
  const last = turns.filter((turn) => !isUnasked(turn)).at(-1);
  return turns.some(({ tool }) => tool.some((entry) => (entry.kind === 'card' || entry.kind === 'report' || entry.kind === 'memory') && entry.state === 'open')) || (last?.role === 'assistant' && (last.meta.questions ?? []).length > 0);
}

/** A chat's note, a folder of chats, or a folder the chats lie in. */
const touches = (path: string, chatsDir: string): boolean => isChatNotePath(path, chatsDir) || chatsDir.startsWith(`${path}/`);

export class ThingChats implements AbilityChats {
  /** The thing of each chat in which something waits. */
  private readonly waits = new Map<string, string>();
  private readonly stale = new Set<string>();
  private allStale = true;
  private reading: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: ThingChatsDeps) {}

  open(ability: string, id: string, windowId: number): void {
    this.deps.show(windowId, { ability, id });
  }

  openDay(windowId: number): void {
    this.deps.showDay(windowId);
  }

  async waiting(ability: string): Promise<readonly string[]> {
    const read = this.reading.catch(() => undefined).then(() => this.catchUp());
    this.reading = read;
    await read;
    return [...this.waits.values()].flatMap((key) => {
      const thing = thingOfKey(key);
      return thing?.ability === ability ? [thing.id] : [];
    });
  }

  onWaiting(changed: () => void): () => void {
    this.listeners.add(changed);
    return () => void this.listeners.delete(changed);
  }

  /** Something in a vault changed; a chat's own note alone is read again alone. */
  async changed({ kind, path, vaultId, from }: VaultChangeEvent): Promise<void> {
    const home = await this.deps.home();
    const places = [{ vaultId, path }, ...(from === undefined ? [] : [from])];
    if (home !== null && !places.some((at) => (at.vaultId ?? home.vaultId) === home.vaultId && (at.path === undefined || touches(at.path, home.chatsDir)))) {
      return;
    }
    if (kind === 'write' && path !== undefined) {
      this.stale.add(path);
    } else {
      this.allStale = true;
    }
    this.listeners.forEach((listener) => listener());
  }

  private async catchUp(): Promise<void> {
    if (this.allStale) {
      // Before the read: what changes meanwhile is read again.
      this.allStale = false;
      this.stale.clear();
      const chats = await this.deps.store.list().catch((error: unknown) => {
        this.allStale = true;
        throw error;
      });
      this.waits.clear();
      chats.filter(({ about }) => about !== undefined).forEach(({ id }) => this.stale.add(id));
    }
    for (const chat of [...this.stale]) {
      this.stale.delete(chat);
      await this.look(chat);
    }
  }

  private async look(chat: string): Promise<void> {
    const view = await this.deps.store.read(chat).catch(() => null);
    const about = view?.frontmatter.about;
    if (view !== null && about !== undefined && waitsForOwner(view.turns)) {
      this.waits.set(chat, about);
    } else {
      this.waits.delete(chat);
    }
  }
}

