import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { parseDocKey } from './diagram-file.js';
import { DiagramTab } from './diagram-tab.js';
import type { EmbedSession } from './embed-session.js';

/** A closed tab's session until its last content is in the file. */
interface Leaving {
  readonly session: EmbedSession;
  readonly written: Promise<boolean>;
  /** Ends its watch over the file. */
  readonly end: () => void;
}

/**
 * The diagram tabs and what of them is not in a file yet. A tab that closes before its content could be written leaves
 * its session here: it goes on trying, a tab opened again on the same diagram takes the content over, and the window
 * asks (`flush`) before it closes.
 */
export class DiagramTabs {
  /** Each with the key of its tab. */
  private readonly open = new Map<EmbedSession, string>();
  private readonly leaving = new Map<string, Leaving>();
  /** Per diagram the last tab that is being filled. */
  private readonly turns = new Map<string, Promise<void>>();

  constructor(private readonly api: DreyPluginApi) {}

  mount(el: HTMLElement, key: string): () => void {
    const tab = new DiagramTab(this.api, el, key, {
      inTurn: (fill) => this.inTurn(key, fill),
      takeOver: () => this.takeOver(key),
      opened: (session) => this.open.set(session, key),
      closed: (session, end) => this.close(key, session, end),
      settled: (session) => this.settled(key, session),
    });
    void tab.start();
    return () => tab.close();
  }

  /** Writes what waits of every diagram; how many could not be written. */
  async flush(): Promise<number> {
    const sessions = [...this.open.keys(), ...[...this.leaving.values()].map(({ session }) => session)];
    const written = await Promise.all(sessions.map((session) => session.flushNow()));
    return written.filter((ok) => !ok).length;
  }

  /** Writes what waits of one file; whether it then holds what every tab of it shows. A tab without a vault id means the open one's. */
  async settle(file: { readonly vaultId: string; readonly path: string }): Promise<boolean> {
    const same = (key: string): boolean => {
      const ref = parseDocKey(key);
      return ref !== null && ref.path.toLowerCase() === file.path.toLowerCase() && (ref.vaultId ?? file.vaultId) === file.vaultId;
    };
    const sessions = [...this.open].filter(([, key]) => same(key)).map(([session]) => session);
    sessions.push(...[...this.leaving].filter(([key]) => same(key)).map(([, { session }]) => session));
    return (await Promise.all(sessions.map((session) => session.settle()))).every((written) => written);
  }

  /**
   * Tabs of one diagram are filled one after the other: one that waits for the content of a closed tab is itself such a
   * tab for the next when it was closed meanwhile, and that one must not read the file before its write.
   */
  private inTurn(key: string, fill: () => Promise<void>): Promise<void> {
    const turn = (this.turns.get(key) ?? Promise.resolve()).then(fill).finally(() => {
      if (this.turns.get(key) === turn) {
        this.turns.delete(key);
      }
    });
    this.turns.set(key, turn);
    return turn;
  }

  /** Waits for the last write of every tab closed before on this diagram; the content when one failed. */
  private async takeOver(key: string): Promise<string | Uint8Array | null> {
    for (let left = this.leaving.get(key); left !== undefined; left = this.leaving.get(key)) {
      const written = await left.written;
      const unsaved = written ? null : await left.session.takeUnsaved();
      this.forget(key, left);
      if (unsaved !== null) {
        return unsaved;
      }
    }
    return null;
  }

  /** A closed tab's session has nothing to write any more: a later try went through, or its file is gone. */
  private settled(key: string, session: EmbedSession): void {
    const left = this.leaving.get(key);
    if (left?.session === session) {
      this.forget(key, left);
    }
  }

  private close(key: string, session: EmbedSession, end: () => void): void {
    this.open.delete(session);
    const left: Leaving = { session, written: session.dispose(), end };
    this.leaving.set(key, left);
    void left.written.then((written) => {
      if (written) {
        this.forget(key, left);
      }
    });
  }

  private forget(key: string, left: Leaving): void {
    left.end();
    if (this.leaving.get(key) === left) {
      this.leaving.delete(key);
    }
  }
}
