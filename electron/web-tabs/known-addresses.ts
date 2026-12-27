/**
 * Which addresses the model may open once a conversation read one of the owner's own tabs (ADR-0183). A hostile page
 * could else make it write what it read into an address. A search result and an address the owner wrote are open. A link
 * on a page the Assistant opened is not: a page can hold a link for every number there is, and which one is opened tells
 * the number. Such an address is asked for each time. Drey collects them here itself; no word of the model's gets in,
 * so also not the words it searched for.
 */
import { addressesTyped } from '../../packages/web-tools/src/index';

const MOST_CHATS = 50;
const MOST_ADDRESSES = 20_000;

/** `linked`: only a page the Assistant opened names it. */
export type Standing = 'open' | 'linked' | 'unknown';

interface Known {
  readonly found: Set<string>;
  readonly linked: Set<string>;
}

export class KnownAddresses {
  private readonly chats = new Map<string, Known>();

  /** The addresses of a search's results. */
  addFound(chat: string, addresses: readonly string[]): void {
    fill(this.of(chat).found, addresses);
  }

  /** The addresses a page names, and the one it led to itself. */
  addLinked(chat: string, addresses: readonly string[]): void {
    fill(this.of(chat).linked, addresses);
  }

  /** The same address to the last letter. `typed`: the messages the owner wrote. */
  standing(chat: string, address: string, typed: readonly string[]): Standing {
    const asked = URL.canParse(address) ? new URL(address).href : null;
    const known = this.chats.get(chat);
    if (asked === null) {
      return 'unknown';
    }
    if (known?.found.has(asked) === true || typed.some((text) => addressesTyped(text).includes(asked))) {
      return 'open';
    }
    return known?.linked.has(asked) === true ? 'linked' : 'unknown';
  }

  private of(chat: string): Known {
    const known = this.chats.get(chat) ?? { found: new Set<string>(), linked: new Set<string>() };
    this.chats.delete(chat);
    this.chats.set(chat, known); // the last one used is the last one forgotten
    if (this.chats.size > MOST_CHATS) {
      this.chats.delete(this.chats.keys().next().value!);
    }
    return known;
  }
}

function fill(known: Set<string>, addresses: readonly string[]): void {
  addresses.filter(() => known.size < MOST_ADDRESSES).forEach((address) => known.add(address));
}
