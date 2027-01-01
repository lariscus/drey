import type { ComponentAction, ComponentReply, RunningServicePart, ServiceComponentRow, ServicePartContext, ServiceReply } from '../../../../shared/plugin-api/service-part';
import type { ServicePartLook, ServicePartView } from '../../../../shared/plugin-api/service-view';
import { TERMINALS } from './component-name';
import type { HostLink } from './host-link';
import { processAlive } from '../process-list';
import { removeHostRecord, readHostRecord, type HostRecord } from './host-record';
import type { StartedHost } from './host-starter';
import type { ListedTerminal } from './wire';

const END = 'end';
/** The host waits three seconds for its shells. */
const END_MS = 5_000;
/** A host that hangs says no farewell. It is ended all the same. */
const FAREWELL_MS = 1_000;

export type PartWords = (key: 'terminal.service.label' | 'terminal.service.none' | 'terminal.service.running' | 'terminal.service.end' | 'terminal.service.end_ask', params?: Record<string, string | number>) => string;

export interface TerminalPartDeps {
  /** Starts a host; rejects when none comes up or its files would not stay. */
  readonly start: (folder: string, mayStay: (record: HostRecord) => Promise<string | null>) => Promise<StartedHost>;
  /** Connects to one that runs. */
  readonly meet: (record: HostRecord) => Promise<HostLink | null>;
  /**
   * Ends the process with all it started, on Windows, where a window opened from a shell does not hang on its console.
   * Null elsewhere: there the host ends its shells, and each passes that on to its jobs.
   */
  readonly endTree: ((pid: number) => Promise<unknown>) | null;
  /** Whether an update replaces the files this service runs from. */
  readonly replaceable: boolean;
  readonly words: PartWords;
}

/**
 * The terminal's part of Drey Service. It starts the host of the terminals, shows what runs there and ends it. What is
 * typed and printed goes between Drey and the host alone, so a service that restarts disturbs no terminal.
 */
export class TerminalPart implements RunningServicePart {
  private host: StartedHost | null = null;
  private terminals: readonly ListedTerminal[] = [];
  private starting: Promise<void> | null = null;
  /** The host said that it is about to end. */
  private farewell: () => void = () => undefined;

  constructor(
    private readonly ctx: Pick<ServicePartContext, 'dataFolder' | 'log' | 'changed' | 'keepFiles'>,
    private readonly deps: TerminalPartDeps,
  ) {}

  /** Meets the host an earlier service started. One that runs and does not answer now is asked again at every look. */
  async meet(): Promise<void> {
    const record = await readHostRecord(this.ctx.dataFolder);
    const link = record === null ? null : await this.deps.meet(record);
    if (record !== null && link !== null) {
      await this.ctx.keepFiles(record.pid, record.files);
      this.hold({ record, link });
      this.ctx.log(TERMINALS, `met the terminal host ${record.pid} again`);
    } else if (record !== null && !processAlive(record.pid)) {
      await removeHostRecord(this.ctx.dataFolder);
    }
  }

  components(): Readonly<Record<string, ServiceComponentRow>> {
    const { host, terminals } = this;
    return { [TERMINALS]: { state: this.starting !== null ? 'starting' : host === null ? 'stopped' : 'running', detail: null, ...(host === null ? {} : { pid: host.record.pid, count: terminals.length }) } };
  }

  keepsAlive(): { readonly reason: string } | null {
    return this.terminals.length === 0 ? null : { reason: this.deps.words('terminal.service.running', { n: this.terminals.length }) };
  }

  async tick(): Promise<void> {
    if (this.host === null && this.starting === null) {
      await this.meet();
    }
  }

  /** A Drey that quits ends its own terminals first, so each one here is another's, or waits for a Drey that is gone. */
  waitsForDrey(): boolean {
    return this.terminals.length > 0;
  }

  async control(_component: string, action: ComponentAction): Promise<ComponentReply> {
    if (action === 'restart') {
      return { ok: false, error: 'the terminal host starts and stops only' };
    }
    try {
      await (action === 'start' ? this.start() : this.end());
      return { ok: true, record: this.components()[TERMINALS]! };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async choose(entry: string): Promise<ServiceReply> {
    return entry === END ? this.control(TERMINALS, 'stop') : { ok: false, error: `no entry ${entry}` };
  }

  view(): Promise<ServicePartView> {
    return Promise.resolve({ ...this.look(this.terminals), gone: this.look([]) });
  }

  /** The terminals go on, and the next service meets them, those of a host that only just starts too. */
  async handOver(): Promise<ServiceReply> {
    await this.letGo();
    return { ok: true };
  }

  takeBack(): Promise<void> {
    return this.host === null ? this.meet() : Promise.resolve();
  }

  endWork(): Promise<void> {
    return this.end();
  }

  stop(): Promise<void> {
    return this.letGo();
  }

  private look(terminals: readonly ListedTerminal[]): ServicePartLook {
    const { words } = this.deps;
    const live = terminals.length > 0;
    const row = { label: words('terminal.service.label'), detail: live ? [...new Set(terminals.map(({ folder }) => folder))].join(', ') : words('terminal.service.none'), actions: live ? (['stop'] as const) : [], settings: null };
    const message = words('terminal.service.end_ask', { n: terminals.length });
    return { rows: { [TERMINALS]: row }, ...(live ? { menu: [{ id: END, label: words('terminal.service.end'), enabled: true, confirm: { message, button: words('terminal.service.end') } }] } : {}) };
  }

  private async start(): Promise<void> {
    if (this.host !== null) {
      return;
    }
    this.starting ??= this.begin().finally(() => {
      this.starting = null;
    });
    await this.starting;
  }

  private async begin(): Promise<void> {
    await this.meet();
    if (this.host !== null) {
      return;
    }
    const host = await this.deps.start(this.ctx.dataFolder, (record) => this.refusal(record));
    this.hold(host);
    this.ctx.log(TERMINALS, `the terminal host runs (pid ${host.record.pid})`);
  }

  /** Why this host must not be used: an installer would end it with every program in it, and nobody would have been asked. */
  private async refusal({ pid, files }: HostRecord): Promise<string | null> {
    const kept = await this.ctx.keepFiles(pid, files);
    return kept || !this.deps.replaceable ? null : 'an update of Drey would end the terminals: Drey Service runs from the folder Drey is installed in';
  }

  private hold(host: StartedHost): void {
    this.host = host;
    host.link.onMessage((message) => {
      if (message.type === 'leaving') {
        this.farewell();
      } else if (message.type === 'running') {
        this.terminals = (message as { readonly terminals: readonly ListedTerminal[] }).terminals;
        this.ctx.changed();
      }
    });
    host.link.onClose((ordered) => {
      if (this.host === host) {
        this.host = null;
        this.terminals = [];
        this.ctx.log(TERMINALS, ordered ? 'the terminal host has ended' : 'the terminal host is gone', ordered ? 'info' : 'warn');
        void removeHostRecord(this.ctx.dataFolder).then(() => this.ctx.changed());
      }
    });
  }

  private async letGo(): Promise<void> {
    await this.starting?.catch(() => undefined);
    const { host } = this;
    this.host = null;
    this.terminals = [];
    host?.link.close();
  }

  private async end(): Promise<void> {
    await this.starting?.catch(() => undefined);
    if (this.host === null) {
      await this.meet();
    }
    const { host } = this;
    if (host === null) {
      return;
    }
    const gone = new Promise<void>((resolve) => host.link.onClose(() => resolve()));
    const { endTree } = this.deps;
    if (endTree !== null && this.terminals.length > 0) {
      const said = new Promise<void>((resolve) => (this.farewell = resolve));
      host.link.send({ type: 'farewell' });
      await within(said, FAREWELL_MS);
      await endTree(host.record.pid);
    }
    host.link.send({ type: 'shutdown' }); // to one that is still there
    await within(gone, END_MS);
  }
}

function within(what: Promise<void>, ms: number): Promise<unknown> {
  return Promise.race([what, new Promise((resolve) => setTimeout(resolve, ms))]);
}
