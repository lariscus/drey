interface SessionRecord {
  ownerId: number;
  readonly profileId: string;
  /** Where it started. */
  readonly folder: string | undefined;
  /** The shell's process; null until the host started it. */
  pid: number | null;
  /** Somebody said that it ends; its process may take a while. */
  ending: boolean;
  seq: number;
}

/**
 * The sessions main knows of: which window (WebContents id) started each,
 * so only that window can type into, resize or end it, and the frame
 * counter `seq` of its `data` events.
 */
export class SessionRegistry {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly pages = new Map<number, number>();

  add(sessionId: string, ownerId: number, profileId: string, folder?: string): void {
    this.sessions.set(sessionId, { ownerId, profileId, folder, pid: null, ending: false, seq: 0 });
  }

  folderOf(sessionId: string): string | undefined {
    return this.sessions.get(sessionId)?.folder;
  }

  started(sessionId: string, pid: number): void {
    const record = this.sessions.get(sessionId);
    if (record !== undefined) {
      record.pid = pid;
    }
  }

  /** The shell's process, or null for a session that is gone or still starting. */
  pidOf(sessionId: string): number | null {
    return this.sessions.get(sessionId)?.pid ?? null;
  }

  setEnding(sessionId: string): void {
    const record = this.sessions.get(sessionId);
    if (record !== undefined) {
      record.ending = true;
    }
  }

  isEnding(sessionId: string): boolean {
    return this.sessions.get(sessionId)?.ending === true;
  }

  remove(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  has(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  isOwnedBy(sessionId: string, ownerId: number): boolean {
    return this.sessions.get(sessionId)?.ownerId === ownerId;
  }

  /** The window a session belongs to, or null for a session that is gone. */
  ownerOf(sessionId: string): number | null {
    return this.sessions.get(sessionId)?.ownerId ?? null;
  }

  /** Every session of a window passes to another one. */
  moveTo(from: number, to: number): void {
    for (const record of this.sessions.values()) {
      if (record.ownerId === from) {
        record.ownerId = to;
      }
    }
  }

  /** The next frame number of a session, or null for one that is gone. */
  nextSeq(sessionId: string): number | null {
    const record = this.sessions.get(sessionId);
    if (record === undefined) {
      return null;
    }
    record.seq += 1;
    return record.seq;
  }

  /** Every live session (the quit guard asks each whether a program runs). */
  all(): readonly string[] {
    return [...this.sessions.keys()];
  }

  ownedBy(ownerId: number): readonly string[] {
    return [...this.sessions].filter(([, record]) => record.ownerId === ownerId).map(([id]) => id);
  }

  /**
   * Which page of a window asks: a window that closed or started over has another one. A start that waited for
   * something compares it, so no shell comes up for a page that is gone.
   */
  pageOf(ownerId: number): number {
    return this.pages.get(ownerId) ?? 0;
  }

  /** The window's page is gone; the sessions it left. What the window's next page starts is not among them. */
  leave(ownerId: number): readonly string[] {
    this.pages.set(ownerId, this.pageOf(ownerId) + 1);
    return this.ownedBy(ownerId);
  }

  get size(): number {
    return this.sessions.size;
  }
}
