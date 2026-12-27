/**
 * Of which sites a conversation read tabs of the owner's (ADR-0193). What it types into another one could come from
 * there. Of a conversation that did so before Drey started nobody knows which, so it counts as having read others.
 */
const MOST_CHATS = 50;

interface Read {
  readonly sites: Set<string>;
  /** It holds text of tabs that no call of its own read: from before Drey started, or from the record of another chat. */
  others: boolean;
  /** The conversation is marked because of its own calls. */
  own: boolean;
}

/** `marked`: the conversation says that it holds text of his tabs. `brought`: some of it came in by a note, not by a call. */
export interface Marks {
  readonly marked: boolean;
  readonly brought: boolean;
}

export class ReadTabs {
  private readonly chats = new Map<string, Read>();

  /** Before each call about his tabs. */
  begin(chat: string, { marked, brought }: Marks): void {
    const known = this.chats.get(chat) ?? { sites: new Set<string>(), others: false, own: false };
    known.others ||= brought || (marked && !known.own);
    this.keep(chat, known);
  }

  /** What a call of its own answered marks the conversation from now on. */
  answered(chat: string): void {
    const known = this.chats.get(chat);
    if (known !== undefined) {
      known.own = true;
    }
  }

  /** A tool read the record of another chat to it, which holds text of his tabs. */
  bring(chat: string): void {
    this.keep(chat, { ...(this.chats.get(chat) ?? { sites: new Set<string>(), own: false }), others: true });
  }

  private keep(chat: string, known: Read): void {
    this.chats.delete(chat);
    this.chats.set(chat, known);
    if (this.chats.size > MOST_CHATS) {
      this.chats.delete(this.chats.keys().next().value!);
    }
  }

  read(chat: string, address: string): void {
    this.chats.get(chat)?.sites.add(new URL(address).origin);
  }

  /** Whether it read a tab of another site than `site`. */
  isMixed(chat: string, site: string): boolean {
    const known = this.chats.get(chat);
    return known === undefined || known.others || [...known.sites].some((one) => one !== site);
  }
}
