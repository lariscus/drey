/** The turns that came from a page outside Drey and run in a chat now (ADR-0215): the panel shows them and stops them as its own. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { AWAY_IPC, AWAY_RUNS, type AwayRun } from '../shared/away.js';
import { Listeners } from './listeners.js';

export class AwayRuns {
  private runs: readonly AwayRun[] = [];
  private told = false;
  private readonly changed = new Listeners<[]>();

  constructor(private readonly backend: Pick<DreyPluginApi['backend'], 'invoke' | 'on'>) {
    backend.on(AWAY_RUNS, (runs) => {
      this.told = true;
      this.set(runs as readonly AwayRun[]);
    });
  }

  /** Those that ran before this window was there; what main told since is newer. */
  async read(): Promise<void> {
    const runs = (await this.backend.invoke(AWAY_IPC.runs).catch(() => null)) as readonly AwayRun[] | null;
    if (runs !== null && !this.told) {
      this.set(runs);
    }
  }

  onChange(listener: () => void): () => void {
    return this.changed.add(listener);
  }

  /** The chat's turn as its target tells the host; null: none runs. */
  in(chat: string | null): { readonly since: number; readonly elsewhere: true; stop(): void } | null {
    const run = this.runs.find((one) => one.chat === chat);
    return run === undefined ? null : { since: run.since, elsewhere: true, stop: () => void this.backend.invoke(AWAY_IPC.stop, run.chat).catch(() => undefined) };
  }

  private set(runs: readonly AwayRun[]): void {
    this.runs = runs;
    this.changed.fire();
  }
}
