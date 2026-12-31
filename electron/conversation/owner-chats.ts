/**
 * `ctx.chats` (ADR-0215): the way from a plugin's own page to the owner's chats with Pia. The Assistant holds them; here
 * stands only who may hold them, that a page names things of its own plugin alone, and what is said while nobody holds any.
 */
import type { OwnerChatEvent, OwnerChatMessage, OwnerChats, PluginOwnerChats } from '../../shared/plugin-api';
import { isIdOf } from '../abilities';

/** The plugin that keeps the owner's chats. */
const CHATS_OF = 'assistant';

export interface OwnerChatsPorts {
  /** Why nothing of a message was taken while nobody holds the chats, for the owner. */
  readonly off: () => string;
  readonly log: (message: string) => void;
}

export class OwnerChatsDoor {
  private held: OwnerChats | null = null;
  private readonly listeners = new Set<(event: OwnerChatEvent) => void>();

  constructor(private readonly ports: OwnerChatsPorts) {}

  /** `ctx.chats` of one plugin. `track` ties what it registers to its life. */
  of(pluginId: string, track: (off: () => void) => () => void): PluginOwnerChats {
    const held = async <T>(ask: (chats: OwnerChats) => Promise<T>, none: T): Promise<T> => (this.held === null ? none : ask(this.held));
    return {
      state: () => held((chats) => chats.state(), { kind: 'off' }),
      list: () => held((chats) => chats.list(), []),
      read: (chat) => held((chats) => chats.read(chat), null),
      file: (chat, id) => held((chats) => chats.file(chat, id), null),
      send: (message) => held((chats) => chats.send(ownThings(pluginId, message)), { kind: 'refused', why: 'off', text: this.ports.off() }),
      waiting: () => held((chats) => chats.waiting(), []),
      answer: (answering) => held((chats) => chats.answer(answering), { kind: 'refused', why: 'off', text: this.ports.off() }),
      stop: (chat) => held((chats) => chats.stop(chat), false),
      seen: (chat) => held((chats) => chats.seen(chat), undefined),
      click: (click) => held((chats) => chats.click(click), { kind: 'refused' }),
      onChange: (listener) => {
        this.listeners.add(listener);
        return track(() => void this.listeners.delete(listener));
      },
      hold: (chats) => track(this.hold(pluginId, chats)),
    };
  }

  private hold(pluginId: string, chats: OwnerChats): () => void {
    if (pluginId !== CHATS_OF || this.held !== null) {
      this.ports.log(`the plugin "${pluginId}" may not keep the owner's chats`);
      return () => undefined;
    }
    this.held = chats;
    const quiet = chats.onChange((event) => this.tell(event));
    this.tell({ kind: 'chats' });
    return () => {
      quiet();
      this.held = null;
      this.tell({ kind: 'chats' });
    };
  }

  /** A page that fails to hear one event must not keep the next one from hearing it. */
  private tell(event: OwnerChatEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        this.ports.log(`a page of the owner's chats: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

/** A page speaks only of things of its own plugin: another's id would let it read that one through Pia. */
function ownThings(pluginId: string, { about, things, ...message }: OwnerChatMessage): OwnerChatMessage {
  const own = things?.filter(({ ability }) => isIdOf(pluginId, ability)) ?? [];
  return { ...message, ...(about !== undefined && isIdOf(pluginId, about.ability) ? { about } : {}), ...(own.length === 0 ? {} : { things: own }) };
}
