/**
 * Which addresses the model may open once a conversation read one of the owner's own tabs (ADR-0183). A hostile page
 * could else make it write what it read into an address. So only addresses count that nobody could have made up from
 * the tab: from a search result, from a page the Assistant opened itself, from the owner's own messages. Drey collects
 * them here itself; no word of the model's gets in.
 */
import { addressesIn, addressesTyped } from '../../packages/web-tools/src/index';

const MOST_CHATS = 50;
const MOST_ADDRESSES = 20_000;

export class KnownAddresses {
  private readonly chats = new Map<string, Set<string>>();

  add(chat: string, addresses: readonly string[]): void {
    const known = this.chats.get(chat) ?? new Set<string>();
    this.chats.delete(chat);
    this.chats.set(chat, known); // the last one used is the last one forgotten
    addresses.filter(() => known.size < MOST_ADDRESSES).forEach((address) => known.add(address));
    if (this.chats.size > MOST_CHATS) {
      this.chats.delete(this.chats.keys().next().value!);
    }
  }

  addText(chat: string, text: string): void {
    this.add(chat, addressesIn(text));
  }

  /** The same address to the last letter. `typed`: the messages the owner wrote. */
  has(chat: string, address: string, typed: readonly string[]): boolean {
    const asked = URL.canParse(address) ? new URL(address).href : null;
    return asked !== null && (this.chats.get(chat)?.has(asked) === true || typed.some((text) => addressesTyped(text).includes(asked)));
  }
}
