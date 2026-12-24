import type { KeptLayout } from '../shared/protocol';
import type { KeptTerminals } from './kept-terminals';
import type { SessionEnd } from './session-end';
import type { SessionRegistry } from './session-registry';

export interface LeavingPageDeps {
  readonly registry: Pick<SessionRegistry, 'leave' | 'ownedBy'>;
  readonly end: Pick<SessionEnd, 'end' | 'hangUp'>;
  readonly kept: Pick<KeptTerminals, 'holds' | 'park' | 'forgetWindow'>;
  /** The id of the workspace in front, null without one. */
  readonly workspace: () => Promise<string | null>;
}

/**
 * What a page of the window leaves behind. A page left for another workspace leaves its terminals running, for the
 * return (ADR-0149). A closed window ended them on purpose, after a question: everything started from them ends too.
 * A page that was only loaded anew, or crashed, asked nobody: its shells hang up, and a window opened from one stays.
 */
export class LeavingPage {
  /** The workspace each window is about to leave, and its terminals as they stood. */
  private readonly leaving = new Map<number, { readonly workspace: string | null; readonly layout: KeptLayout }>();
  /** The pages gone so far are dealt with; what they left can be asked for. */
  settled: Promise<void> = Promise.resolve();

  constructor(private readonly deps: LeavingPageDeps) {}

  /** The window is about to start over on another workspace. It may still not happen, so the next page has to show another one. */
  async announce(windowId: number, layout: KeptLayout): Promise<void> {
    if (this.deps.registry.ownedBy(windowId).length === 0) {
      return; // nobody watches a window without a terminal: this would wait for a later page, which announced nothing
    }
    this.leaving.set(windowId, { workspace: await this.deps.workspace(), layout });
  }

  /** What the window's next page starts meanwhile stays. */
  left(windowId: number, closed: boolean): Promise<void> {
    const done = this.leave(windowId, closed);
    this.settled = Promise.all([this.settled, done.catch(() => undefined)]).then(() => undefined);
    return done;
  }

  private async leave(windowId: number, closed: boolean): Promise<void> {
    const sessions = this.deps.registry.leave(windowId);
    const before = this.leaving.get(windowId);
    this.leaving.delete(windowId);
    if (closed) {
      this.deps.kept.forgetWindow(windowId);
      await Promise.all(sessions.map((id) => this.deps.end.end(id)));
      return;
    }
    const shown = sessions.filter((id) => !this.deps.kept.holds(id));
    if (before !== undefined && before.workspace !== (await this.deps.workspace().catch(() => before.workspace))) {
      this.deps.kept.park(windowId, before.workspace, before.layout, shown);
      return;
    }
    await Promise.all(shown.map((id) => this.deps.end.hangUp(id)));
  }
}
