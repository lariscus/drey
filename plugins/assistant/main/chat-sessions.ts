/**
 * What the engine remembers of a chat between its turns, in memory (req-349) —
 * the "session state" of the concept (§8). A chat note stores a user turn's
 * question and the note's PATH, never the message that was sent (ADR-0048), but
 * the prompt cache keys on an identical prefix: to replay a turn as it was sent,
 * the engine keeps each user turn's message exactly as it went out (the replay
 * builder puts it back unchanged).
 *
 * Nothing here is persisted. After a restart the state is gone: the chat replays
 * from the note (questions, no bodies), and the cache is cold anyway.
 */

interface ChatState {
  readonly sent: Map<number, string>;
  /** The user turns whose message only named files: a call without tools cannot read them, so it does not replay it. */
  readonly naming: Set<number>;
  /** The provider's session of the last answer, and the earlier files it was started without (`ReplayAccess.refused`). */
  session?: { readonly ref: string; readonly without: ReadonlySet<string> };
}

/** Chats remembered at once; the oldest is forgotten first. */
const MAX_CHATS = 24;

export class ChatSessions {
  private readonly chats = new Map<string, ChatState>();

  /** The messages of the chat's past user turns as they were sent, for a call that takes tools or not; empty when nothing is remembered. */
  sentMessages(chatPath: string, withTools: boolean): ReadonlyMap<number, string> {
    const chat = this.chats.get(chatPath);
    return new Map([...(chat?.sent ?? [])].filter(([index]) => withTools || chat?.naming.has(index) !== true));
  }

  /** One answered turn: its user turn's index, the message as it was sent, and whether it only named a file. */
  record(chatPath: string, userIndex: number, sent: { readonly message: string; readonly naming: boolean }): void {
    const chat = this.touch(chatPath);
    chat.sent.set(userIndex, sent.message);
    chat.naming[sent.naming ? 'add' : 'delete'](userIndex);
  }

  /**
   * Whether the chat's provider session may go on although `refused` earlier files are closed to this turn's reader now:
   * a session keeps what it was sent, so only one that was started without them. After a restart nothing is known of a
   * session, and one refused file starts a new one.
   */
  mayResume(chatPath: string, ref: string, refused: readonly string[]): boolean {
    const session = this.chats.get(chatPath)?.session;
    return refused.every((file) => session?.ref === ref && session.without.has(file));
  }

  /** The session a turn left: `resumed` went on from that one, else it was started without `refused`. */
  recordSession(chatPath: string, ref: string, from: { readonly resumed: boolean; readonly refused: readonly string[] }): void {
    const state = this.touch(chatPath);
    state.session = { ref, without: from.resumed ? (state.session?.without ?? new Set()) : new Set(from.refused) };
  }

  /** Forget a chat, or every chat of a folder, that was deleted. */
  forget(deleted: string): void {
    for (const chatPath of [...this.chats.keys()].filter((one) => one === deleted || one.startsWith(`${deleted}/`))) {
      this.chats.delete(chatPath);
    }
  }

  private touch(chatPath: string): ChatState {
    const existing = this.chats.get(chatPath);
    this.chats.delete(chatPath);
    const state = existing ?? { sent: new Map<number, string>(), naming: new Set<number>() };
    this.chats.set(chatPath, state);
    if (this.chats.size > MAX_CHATS) {
      const oldest = this.chats.keys().next().value;
      if (oldest !== undefined) {
        this.chats.delete(oldest);
      }
    }
    return state;
  }
}
