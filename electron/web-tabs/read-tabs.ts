/**
 * Of which sites a conversation read tabs of the owner's (ADR-0193). What it types into another one could come from
 * there. Of a conversation that did so before Drey started nobody knows which, so it counts as having read others.
 */
const MOST_CHATS = 50;

interface Read {
  readonly sites: Set<string>;
  readonly before: boolean;
}

export class ReadTabs {
  private readonly chats = new Map<string, Read>();

  /** Before each call about his tabs. `marked`: the conversation says that it read some already. */
  begin(chat: string, marked: boolean): void {
    const known = this.chats.get(chat) ?? { sites: new Set<string>(), before: marked };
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
    return known === undefined || known.before || [...known.sites].some((one) => one !== site);
  }
}
