/** The turns that run or wait in the owner's chats, a window's and those of a page outside Drey (ADR-0215): one chat, one Stop, from either side. */
import type { AwayRun } from '../shared/away.js';

interface ChatTurn {
  chat: string | null;
  readonly since: number;
  readonly away: boolean;
}

export class ChatTurns {
  private readonly turns = new Map<string, ChatTurn>();

  /** `runs`: hears of each change to {@link away}. */
  constructor(private readonly runs: (runs: readonly AwayRun[]) => void) {}

  /** `chat`: null for one that has no note yet. */
  begin(turnId: string, chat: string | null, away: boolean): void {
    this.turns.set(turnId, { chat, since: Date.now(), away });
    this.changed(away && chat !== null);
  }

  /** The turn's question stands in `chat`. */
  stands(turnId: string, chat: string): void {
    const turn = this.turns.get(turnId);
    if (turn !== undefined && turn.chat !== chat) {
      turn.chat = chat;
      this.changed(turn.away);
    }
  }

  end(turnId: string): void {
    const turn = this.turns.get(turnId);
    this.turns.delete(turnId);
    this.changed(turn?.away === true && turn.chat !== null);
  }

  has(turnId: string): boolean {
    return this.turns.has(turnId);
  }

  /** The ids of the turns in `chat`. */
  of(chat: string): readonly string[] {
    return [...this.turns].filter(([, turn]) => turn.chat === chat).map(([turnId]) => turnId);
  }

  /** Those that came from a page outside Drey. */
  away(): readonly AwayRun[] {
    return [...this.turns.values()].flatMap(({ chat, since, away }) => (away && chat !== null ? [{ chat, since }] : []));
  }

  private changed(tell: boolean): void {
    if (tell) {
      this.runs(this.away());
    }
  }
}
