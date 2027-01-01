import { PLUGIN_PART_LIMITS_MS, type MainPluginContext } from '../../../shared/plugin-api';
import type { CommandRuns } from './command-runs';
import type { PtyHostClient } from './pty-host-client';
import { createQuitGuard } from './quit-guard';
import type { RunLeftovers } from './run-job/run-leftovers';
import type { RunningPrograms } from './running-programs';
import type { SessionRegistry } from './session-registry';

/** Drey takes a part that is late as one without work, and would not ask: so an answer goes out a second before. */
const COUNT_MS = PLUGIN_PART_LIMITS_MS.work - 1_000;
/** How long the end of the terminals may take to be heard of after their programs were ended. */
const GONE_MS = 5_000;

export interface QuitWorkDeps {
  readonly host: Pick<PtyHostClient, 'outlives' | 'empty'>;
  readonly registry: Pick<SessionRegistry, 'all'>;
  readonly programs: Pick<RunningPrograms, 'count'>;
  readonly leftovers: Pick<RunLeftovers, 'look' | 'programs'>;
  readonly runs: Pick<CommandRuns, 'stopAllNow'>;
  /** Ends a terminal with everything started from it. */
  readonly end: (sessionId: string) => Promise<void>;
  /** The owner's setting: whether he is asked before programs end. */
  readonly asks: () => Promise<boolean>;
  readonly countMs?: number;
  readonly t: MainPluginContext['i18n']['t'];
}

/** What runs in the terminals when Drey quits. Those that go on without Drey are part of the one question about Drey Service. */
export class QuitWork {
  /** The owner was asked at this quit and said yes. */
  agreed = false;
  /** At this quit nothing was found running in the terminals: their host alone ends all there is. */
  quiet = false;
  /** What {@link count} found, for that question. */
  words = '';
  /** {@link count} named what ended commands left running. Unnamed it stays: nothing else would tell that it ends. */
  private named = false;

  constructor(private readonly deps: QuitWorkDeps) {}

  async running(): Promise<{ readonly count: number; readonly left: readonly string[] }> {
    const [count] = await Promise.all([this.deps.programs.count(this.deps.registry.all()), this.deps.leftovers.look()]);
    const left = this.deps.leftovers.programs();
    this.quiet = count + left.length === 0;
    return { count, left };
  }

  async count(): Promise<number> {
    this.named = this.deps.host.outlives && (await this.deps.asks());
    if (!this.named) {
      return 0;
    }
    const { count, left } = await this.inTime();
    this.words = this.said('terminal.quit.runs', count, left);
    return count + left.length;
  }

  /** What runs; every terminal when that is not known in time, because asking costs less than lost work. */
  private async inTime(): Promise<{ readonly count: number; readonly left: readonly string[] }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Awaited<ReturnType<QuitWork['running']>>>((resolve) => {
      timer = setTimeout(() => resolve({ count: this.deps.registry.all().length, left: this.deps.leftovers.programs() }), this.deps.countMs ?? COUNT_MS);
    });
    return Promise.race([this.running(), late]).finally(() => clearTimeout(timer));
  }

  /**
   * The terminals of this Drey end, those of another one in the same host go on. It waits until the host has told of each
   * end: what is there then belongs to somebody else, and keeps Drey Service.
   */
  async endAll(): Promise<void> {
    if (this.deps.host.outlives) {
      this.deps.runs.stopAllNow(this.named);
      await Promise.all(this.deps.registry.all().map((id) => this.deps.end(id)));
      await this.deps.host.empty(GONE_MS);
    }
  }

  /** One sentence for the terminals, one for what commands left. */
  said(key: 'terminal.quit.detail' | 'terminal.quit.ends' | 'terminal.quit.runs', count: number, left: readonly string[]): string {
    const { t } = this.deps;
    return [...(count > 0 ? [t(key, { n: count })] : []), ...(left.length > 0 ? [t('terminal.quit.left', { programs: left.join(', ') })] : [])].join('\n');
  }

  /** The terminals end with this Drey. */
  get own(): boolean {
    return !this.deps.host.outlives;
  }

  /** Whether the owner is asked by the plugin itself. */
  async asks(): Promise<boolean> {
    return this.own && this.deps.asks();
  }
}

/** The plugin's own question, and its line in the question about an update, for terminals that end with Drey. */
export function registerQuit({ app, i18n }: Pick<MainPluginContext, 'app' | 'i18n'>, quit: QuitWork): void {
  app.registerQuitGuard(
    createQuitGuard({
      running: () => quit.running(),
      asks: () => quit.asks(),
      agreed: (yes) => {
        quit.agreed = yes;
        quit.quiet = false; // said before it is looked at, and after a question about what runs
      },
      ask: async (count, left) =>
        (await app.ask({
          kind: 'warning',
          message: i18n.t('terminal.quit.message'),
          detail: quit.said('terminal.quit.detail', count, left),
          buttons: [i18n.t('terminal.quit.quit'), i18n.t('terminal.quit.cancel')],
          cancel: 1,
        })) === 0,
    }),
    async () => {
      if (!quit.own) {
        return '';
      }
      const { count, left } = await quit.running();
      return quit.said('terminal.quit.ends', count, left);
    },
  );
}
