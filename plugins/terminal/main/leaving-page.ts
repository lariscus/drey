import { KEPT_NOTHING, type KeptLayout } from '../shared/protocol';
import type { KeptTerminals, PlacedLayout } from './kept-terminals';
import type { SessionEnd } from './session-end';
import type { SessionRegistry } from './session-registry';

/** No window has this id: the terminals that go on without one, until the next window asks. */
export const NO_WINDOW = 0;

export interface LeavingPageDeps {
  readonly registry: Pick<SessionRegistry, 'leave' | 'moveTo' | 'isEnding'>;
  readonly end: Pick<SessionEnd, 'end'>;
  readonly kept: Pick<KeptTerminals, 'holds' | 'park' | 'forgetWindow' | 'layouts' | 'moveTo'>;
  /** A shell the page asked for and never got: it is in no layout, and its pane gets another one. */
  readonly unseen: (sessionId: string) => boolean;
  /** The id of the workspace in front, null without one. */
  readonly workspace: () => Promise<string | null>;
  /** The terminals go on without this Drey. */
  readonly outlives: () => boolean;
  /** How every terminal stands now: what the next Drey puts up again. */
  readonly remember: (layouts: readonly PlacedLayout[]) => void;
}

/** A page that shows terminals, as it last told. */
interface Page {
  /** The workspace it was loaded for: another one in front means that this page is about to go. */
  readonly workspace: Promise<string | null>;
  placed: PlacedLayout;
}

/**
 * What a page of the window leaves behind. A page that goes, for another workspace (ADR-0149), loaded anew or crashed,
 * leaves its terminals running for the next one. A closed window ends its own with everything started from them, after
 * a question; those that go on without Drey wait for the next window, and only the end of Drey Service ends them.
 */
export class LeavingPage {
  private readonly pages = new Map<number, Page>();
  /** The pages gone so far are dealt with; what they left can be asked for. */
  settled: Promise<void> = Promise.resolve();

  constructor(private readonly deps: LeavingPageDeps) {}

  /** The page tells how its terminals stand, at every change. */
  async tell(windowId: number, layout: KeptLayout): Promise<void> {
    const page = this.pages.get(windowId) ?? { workspace: this.deps.workspace().catch(() => null), placed: { workspace: null, layout } };
    this.pages.set(windowId, page);
    page.placed = { ...page.placed, layout };
    const workspace = await page.workspace;
    page.placed = { ...page.placed, workspace };
    this.remember();
  }

  /** What the window's next page starts meanwhile stays. */
  left(windowId: number, closed: boolean): Promise<void> {
    const done = this.leave(windowId, closed);
    this.settled = Promise.all([this.settled, done.catch(() => undefined)]).then(() => undefined);
    return done;
  }

  remember(): void {
    const shown = [...this.pages.values()].map(({ placed }) => placed).filter(({ layout }) => layout.tabs.length > 0);
    this.deps.remember([...this.deps.kept.layouts(), ...shown]);
  }

  private async leave(windowId: number, closed: boolean): Promise<void> {
    const { registry, kept } = this.deps;
    const sessions = registry.leave(windowId);
    const page = this.pages.get(windowId);
    this.pages.delete(windowId);
    if (closed && !this.deps.outlives()) {
      kept.forgetWindow(windowId);
      await Promise.all(sessions.map((id) => this.deps.end.end(id)));
      return;
    }
    sessions.filter((id) => this.deps.unseen(id)).forEach((id) => void this.deps.end.end(id));
    const going = sessions.filter((id) => !registry.isEnding(id));
    const workspace = (await page?.workspace) ?? null;
    kept.park(windowId, workspace, page?.placed.layout ?? KEPT_NOTHING, going.filter((id) => !kept.holds(id)));
    if (closed) {
      registry.moveTo(windowId, NO_WINDOW);
      kept.moveTo(windowId, NO_WINDOW);
    }
    this.remember();
  }
}
