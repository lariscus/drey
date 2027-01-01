import type { AdoptPayload, AdoptResult, KeptLayout, KeptTerminalsResult } from '../shared/protocol';
import { TerminalProtocolError } from '../shared/protocol';
import { SessionHistory } from './session-history';
import type { SessionRegistry } from './session-registry';
import type { TerminalHost } from './terminal-service';

export interface KeptTerminalsDeps {
  readonly registry: Pick<SessionRegistry, 'folderOf' | 'isOwnedBy' | 'pidOf'>;
  readonly host: Pick<TerminalHost, 'ack' | 'resize'>;
  /** Command runs the panel has not taken: they keep their own output. */
  readonly runs: { isHeld(sessionId: string): boolean; adopt(sessionId: string, ownerId: number, cols: number, rows: number): AdoptResult };
  readonly conptyBuild?: () => number | undefined;
}

/** The terminals of one workspace a window left. */
interface Kept {
  windowId: number;
  readonly workspace: string | null;
  layout: KeptLayout;
  /** Each terminal, with its exit code once it ended meanwhile. */
  readonly sessions: Map<string, number | null>;
}

/** How the terminals of a workspace stood in their panel. */
export interface PlacedLayout {
  readonly workspace: string | null;
  readonly layout: KeptLayout;
}

/**
 * The terminals of the workspaces that are not in front (ADR-0149): a switch starts the page over, and what runs goes
 * on here, its output kept, until the workspace is in front again and its panel takes them back.
 */
export class KeptTerminals {
  private entries: Kept[] = [];
  private readonly history = new SessionHistory();

  constructor(private readonly deps: KeptTerminalsDeps) {}

  holds(sessionId: string): boolean {
    return this.entryOf(sessionId) !== undefined;
  }

  /** The page of `workspace` is gone; these are its terminals. A panel nobody looked at says nothing of the ones kept before. */
  park(windowId: number, workspace: string | null, layout: KeptLayout, sessions: readonly string[]): void {
    if (sessions.length === 0) {
      return;
    }
    let entry = this.entries.find((kept) => kept.windowId === windowId && kept.workspace === workspace);
    if (entry === undefined) {
      entry = { windowId, workspace, layout, sessions: new Map() };
      this.entries.push(entry);
    } else if (layout.tabs.length > 0) {
      entry.layout = { tabs: [...entry.layout.tabs, ...layout.tabs], active: entry.layout.tabs.length + layout.active };
    }
    for (const id of sessions) {
      entry.sessions.set(id, null);
      const owed = this.history.settle(id);
      if (owed > 0) {
        this.deps.host.ack(id, owed); // the page that is gone never will, and the program would stand still
      }
    }
  }

  /**
   * What the panel of `workspace` takes back. The terminals of a workspace that is no project any more (removed, or the notes
   * folder alone by now: `projects` are those the user can open) come along: nobody could see or end them otherwise.
   */
  of(windowId: number, workspace: string | null, projects: readonly string[]): KeptTerminalsResult {
    const mine = this.entries.filter((kept) => kept.windowId === windowId);
    const here = mine.filter((kept) => kept.workspace === workspace || kept.workspace === null || !projects.includes(kept.workspace));
    return {
      tabs: here.flatMap((kept) => kept.layout.tabs),
      active: here[0]?.layout.active ?? 0,
      sessions: here.flatMap((kept) => [...kept.sessions.keys()]),
      elsewhere: mine.length > here.length,
    };
  }

  /** A pane takes a terminal: what it printed so far, and its output from now on. */
  adopt({ sessionId, cols, rows }: AdoptPayload, windowId: number): AdoptResult {
    if (this.deps.runs.isHeld(sessionId)) {
      const taken = this.deps.runs.adopt(sessionId, windowId, cols, rows);
      this.history.add(sessionId, taken.replay);
      this.release(sessionId);
      return taken;
    }
    const entry = this.entryOf(sessionId);
    const exitCode = entry?.sessions.get(sessionId) ?? null;
    if (entry === undefined || entry.windowId !== windowId || (exitCode === null && !this.deps.registry.isOwnedBy(sessionId, windowId))) {
      throw new TerminalProtocolError('terminal.adopt: no such terminal');
    }
    const replay = this.history.text(sessionId);
    this.release(sessionId);
    if (exitCode === null) {
      this.deps.host.resize(sessionId, cols, rows);
    } else {
      this.history.drop(sessionId);
    }
    const conptyBuild = this.deps.conptyBuild?.();
    const cwd = this.deps.registry.folderOf(sessionId);
    return {
      ...(cwd === undefined ? {} : { cwd }),
      sessionId,
      title: '',
      pid: this.deps.registry.pidOf(sessionId) ?? 0,
      replay,
      ...(exitCode === null ? {} : { exitCode }),
      ...(conptyBuild === undefined ? {} : { conptyBuild }),
    };
  }

  /** Output of a terminal; true when nobody shows it now, so that it is not sent. */
  data(sessionId: string, chunk: string): boolean {
    this.history.add(sessionId, chunk);
    if (this.holds(sessionId)) {
      this.deps.host.ack(sessionId, chunk.length);
      return true;
    }
    this.history.sent(sessionId, chunk.length);
    return false;
  }

  acked(sessionId: string, bytes: number): void {
    this.history.acked(sessionId, bytes);
  }

  /** A terminal ended; true when nobody shows it now: its pane says so later. A run the panel never had is just over. */
  exit(sessionId: string, exitCode: number): boolean {
    const entry = this.entryOf(sessionId);
    if (entry === undefined) {
      this.history.drop(sessionId);
      return false;
    }
    if (this.history.has(sessionId)) {
      entry.sessions.set(sessionId, exitCode);
    } else {
      this.release(sessionId);
    }
    return true;
  }

  /** A terminal found again after Drey ended: it stands in the entry it was parked in, with what it printed so far. */
  printed(sessionId: string, replay: string, exitCode: number | undefined): void {
    this.history.add(sessionId, replay);
    if (exitCode !== undefined) {
      this.entryOf(sessionId)?.sessions.set(sessionId, exitCode);
    }
  }

  layouts(): readonly PlacedLayout[] {
    return this.entries.map(({ workspace, layout }) => ({ workspace, layout }));
  }

  /** Every terminal kept for a window waits for another one now. */
  moveTo(from: number, to: number): void {
    this.entries.filter(({ windowId }) => windowId === from).forEach((kept) => (kept.windowId = to));
  }

  /** The window is gone, or the plugin was switched off: nobody comes back for these. */
  forgetWindow(windowId: number): readonly string[] {
    const gone = this.entries.filter((kept) => kept.windowId === windowId).flatMap((kept) => [...kept.sessions.keys()]);
    this.entries = this.entries.filter((kept) => kept.windowId !== windowId);
    return gone;
  }

  private entryOf(sessionId: string): Kept | undefined {
    return this.entries.find((kept) => kept.sessions.has(sessionId));
  }

  private release(sessionId: string): void {
    this.entryOf(sessionId)?.sessions.delete(sessionId);
    this.entries = this.entries.filter((kept) => kept.sessions.size > 0);
  }
}
