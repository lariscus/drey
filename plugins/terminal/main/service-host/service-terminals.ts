import type { PluginServiceApi, PluginServicePart, ServiceLink } from '../../../../shared/plugin-api';
import { isHostNotice } from '../pty-host/host-messages';
import type { HostConnection } from '../host-connection';
import { meetHost, type HostLink } from './host-link';
import { partFolderIn, readHostRecord } from './host-record';
import { TERMINALS } from './component-name';

/** How long a new terminal waits for Drey Service before it starts without: the pane stands empty meanwhile. */
const SERVICE_WAIT_MS = 20_000;

/** What the plugin tells Drey about its work at a quit. */
export type TerminalWork = Required<Pick<PluginServicePart, 'work' | 'endWork' | 'endIdle' | 'words'>>;

export interface ServiceTerminalsDeps {
  readonly service: PluginServiceApi;
  /** The built file of the part. */
  readonly entry: string;
  /** This Drey's data folder: another Drey of the user has terminals of its own in the same host. */
  readonly owner: string;
  readonly work: TerminalWork;
  readonly log: (message: string) => void;
  readonly waitMs?: number;
}

/** Drey's way to the terminal host that outlives it. Null where there is none: the terminals then run as Drey's own. */
export class ServiceTerminals {
  private readonly link: ServiceLink;
  /** A terminal is asked for: from now on the service is needed. */
  private wanted = false;

  constructor(private readonly deps: ServiceTerminalsDeps) {
    this.link = deps.service.register({
      id: 'terminal',
      entry: deps.entry,
      startsWithWindows: false, // no terminal is there yet
      ...deps.work,
      prepare: async () => (this.wanted || (await this.record()) !== null ? { vault: null } : null),
      connect: () => Promise.resolve(),
    });
  }

  /** The host that runs from before; null without one. */
  async find(): Promise<HostConnection | null> {
    if ((await this.record()) === null) {
      return null;
    }
    // What runs has to be seen and ended somewhere, so the service comes too. The terminals do not wait for it.
    this.link.start().catch((error: unknown) => this.deps.log(`terminal: Drey Service did not start for the terminals that run: ${textOf(error)}`));
    return this.connect();
  }

  /** The host, started when there is none; null when Drey Service cannot give one. */
  async start(): Promise<HostConnection | null> {
    this.wanted = true;
    let late = false;
    const starting = this.started().then((connection) => {
      if (late) {
        connection?.kill();
      }
      return connection;
    });
    const connection = await this.inTime(starting.catch((error: unknown) => this.without(textOf(error))));
    late = connection === undefined;
    return connection ?? (late ? this.without('Drey Service took too long') : null);
  }

  private async started(): Promise<HostConnection | null> {
    const service = (await this.link.start()) === 'ready' ? await this.link.live() : null;
    if (service === null) {
      return null;
    }
    const reply = await fetch(`http://127.0.0.1:${service.port}/components/${TERMINALS}/start`, { method: 'POST', headers: { Authorization: `Bearer ${service.token}` } });
    if (!reply.ok) {
      const { error } = (await reply.json().catch(() => ({}))) as { readonly error?: string };
      return this.without(error ?? `Drey Service answered ${reply.status}`);
    }
    return (await this.connect()) ?? this.without('the terminal host did not answer');
  }

  private without(why: string): null {
    this.deps.log(`terminal: the terminals of this start end with Drey: ${why}`);
    return null;
  }

  private record(): ReturnType<typeof readHostRecord> {
    return readHostRecord(partFolderIn(this.link.home));
  }

  private async connect(): Promise<HostConnection | null> {
    const record = await this.record();
    const link = record === null ? null : await meetHost(record, { role: 'drey', owner: this.deps.owner });
    return record === null || link === null ? null : connectionOf(record.pid, link);
  }

  /** Undefined when it took too long. */
  private inTime<T>(work: Promise<T>): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), this.deps.waitMs ?? SERVICE_WAIT_MS)));
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }
}

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function connectionOf(pid: number, link: HostLink): HostConnection {
  const { startedAt, sessions, states } = link.greeting;
  return {
    pid,
    outliving: { startedAt, found: { sessions, states }, remember: (kept) => link.send({ type: 'state', state: kept }) },
    postMessage: (message) => link.send(message),
    onMessage: (listener) => link.onMessage((message) => isHostNotice(message) && listener(message)),
    onExit: (listener) => link.onClose((ordered) => listener(ordered ? 0 : 1)),
    kill: () => link.close(),
  };
}
