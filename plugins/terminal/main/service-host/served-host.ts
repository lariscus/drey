import { HostCore } from '../pty-host/host-core';
import { isHostCommand, type HostCommand, type HostNotice, type HostRequest, type HostSpawnValue } from '../pty-host/host-messages';
import type { PtySpawner } from '../pty-host/pty-port';
import { SessionHistory } from '../session-history';
import type { FoundSession, FoundTerminals, FromHost, ListedTerminal } from './wire';

/** Who is connected to the host. */
export interface HostClient {
  send(message: FromHost): void;
}

interface Held extends Omit<FoundSession, 'replay' | 'exitCode' | 'pid'> {
  /** 0 until it is there. */
  pid: number;
  /** The Drey that started it, by its data folder. */
  readonly owner: string;
  /** The Drey that shows it now; null while none does. */
  client: HostClient | null;
  exitCode?: number;
}

export interface ServedHostDeps {
  readonly spawner: PtySpawner;
  /** No terminal runs and no Drey is connected: nothing is left to wait for. */
  readonly unused: () => void;
  readonly now?: () => number;
}

/**
 * The terminals that outlive their Drey: a {@link HostCore} for several Dreys that come and go. While nobody shows a
 * terminal, its output is taken here, so that what runs in it never stands still, and its newest part waits for the next.
 */
export class ServedHost {
  private readonly core: HostCore;
  private readonly held = new Map<string, Held>();
  private readonly history = new SessionHistory();
  private readonly dreys = new Map<HostClient, string>();
  private readonly services = new Set<HostClient>();
  /** What each Drey asked to keep beside its terminals, and what it found of earlier ones until it says something itself. */
  private readonly states = new Map<HostClient, { readonly owner: string; readonly kept: readonly unknown[] }>();
  private readonly asked = new Map<number, { readonly client: HostClient; readonly reqId: number; readonly starts: string | null }>();
  private lastRequest = 0;

  constructor(private readonly deps: ServedHostDeps) {
    this.core = new HostCore(deps.spawner, (notice) => this.notice(notice));
  }

  /** A Drey is there: the terminals of its data folder that nobody shows are its own from now on. */
  drey(client: HostClient, owner: string): FoundTerminals {
    this.dreys.set(client, owner);
    const sessions = [...this.held.values()]
      .filter((one) => one.owner === owner && one.client === null)
      .map((one): FoundSession => {
        one.client = client;
        const { owner: _owner, client: _client, ...rest } = one;
        return { ...rest, replay: this.history.text(one.sessionId) };
      });
    const kept = this.statesOf(owner);
    this.states.set(client, { owner, kept });
    return { sessions, states: kept };
  }

  /** Of the Dreys of this data folder that are gone, for the one that comes: two may run side by side. */
  private statesOf(owner: string): readonly unknown[] {
    const gone = [...this.states].filter(([client, one]) => one.owner === owner && !this.dreys.has(client));
    gone.forEach(([client]) => this.states.delete(client));
    return gone.flatMap(([, { kept }]) => kept);
  }

  service(client: HostClient): void {
    this.services.add(client);
    client.send({ type: 'running', terminals: this.running() });
  }

  /** The connection is gone; the terminals go on. */
  left(client: HostClient): void {
    this.services.delete(client);
    this.dreys.delete(client);
    for (const one of this.held.values()) {
      if (one.client === client) {
        one.client = null;
        this.takeOutput(one.sessionId, Number.MAX_SAFE_INTEGER);
      }
    }
    this.lookForUse();
  }

  get connected(): boolean {
    return this.dreys.size + this.services.size > 0;
  }

  /** A message of a Drey. What names a terminal of somebody else does nothing. */
  hear(client: HostClient, message: { readonly type?: unknown; readonly state?: unknown }): void {
    const owner = this.dreys.get(client);
    if (owner === undefined) {
      return;
    }
    if (message.type === 'state') {
      this.states.set(client, { owner, kept: [message.state] });
      this.seen(client);
    } else if (isHostCommand(message)) {
      this.command(client, owner, message);
    }
  }

  /** Everybody hears that the end that comes is no crash. */
  farewell(): void {
    [...this.dreys.keys(), ...this.services].forEach((client) => client.send({ type: 'leaving' }));
  }

  /** Ends every terminal, and says so first. */
  async end(): Promise<void> {
    this.farewell();
    await this.core.dispose();
  }

  private command(client: HostClient, owner: string, command: HostCommand): void {
    if (command.type === 'shutdown') {
      return; // the service's to say
    }
    if (command.type === 'spawn') {
      this.held.set(command.sessionId, { sessionId: command.sessionId, pid: 0, file: command.file, folder: command.cwd, requestedAt: (this.deps.now ?? Date.now)(), owner, client });
      this.request(client, command);
    } else if (this.held.get(command.sessionId)?.client === client) {
      if (command.type === 'busy') {
        this.request(client, command);
      } else {
        this.core.handle(command);
      }
    } else if (command.type === 'busy') {
      client.send({ type: 'reply', reqId: command.reqId, ok: true, value: { busy: false } });
    }
  }

  /** Under a number of the host's own: two Dreys count from one. */
  private request(client: HostClient, command: HostRequest): void {
    const reqId = ++this.lastRequest;
    this.asked.set(reqId, { client, reqId: command.reqId, starts: command.type === 'spawn' ? command.sessionId : null });
    this.core.handle({ ...command, reqId });
  }

  private notice(notice: HostNotice): void {
    if (notice.type === 'reply') {
      this.reply(notice);
      return;
    }
    const one = this.held.get(notice.sessionId);
    if (one === undefined) {
      return;
    }
    if (notice.type === 'data') {
      this.history.add(one.sessionId, notice.chunk);
      if (one.client === null) {
        this.takeOutput(one.sessionId, notice.chunk.length);
      }
    } else if (one.client === null) {
      one.exitCode = notice.exitCode;
    } else {
      this.forget(one.sessionId);
    }
    if (notice.type === 'exit') {
      this.changed(); // first the service: a Drey that quits asks it next whether a terminal is left
    }
    one.client?.send(notice);
  }

  private reply(notice: Extract<HostNotice, { type: 'reply' }>): void {
    const asked = this.asked.get(notice.reqId);
    this.asked.delete(notice.reqId);
    if (asked === undefined) {
      return;
    }
    asked.client.send({ ...notice, reqId: asked.reqId });
    const one = asked.starts === null ? undefined : this.held.get(asked.starts);
    if (one !== undefined && notice.ok) {
      one.pid = (notice.value as HostSpawnValue).pid;
      this.changed();
    } else if (one !== undefined) {
      this.forget(one.sessionId);
    }
  }

  /** This Drey has put up what it found: the ones that had ended are its own to show now. */
  private seen(client: HostClient): void {
    [...this.held.values()].filter((one) => one.client === client && one.exitCode !== undefined).forEach(({ sessionId }) => this.forget(sessionId));
  }

  private takeOutput(sessionId: string, bytes: number): void {
    this.core.handle({ type: 'ack', sessionId, bytes });
  }

  private forget(sessionId: string): void {
    this.held.delete(sessionId);
    this.history.drop(sessionId);
  }

  private running(): readonly ListedTerminal[] {
    return [...this.held.values()].filter(({ exitCode, pid }) => exitCode === undefined && pid !== 0).map(({ sessionId, folder }) => ({ sessionId, folder }));
  }

  private changed(): void {
    const terminals = this.running();
    this.services.forEach((client) => client.send({ type: 'running', terminals }));
    this.lookForUse();
  }

  /** A terminal runs, or a Drey is there. */
  get used(): boolean {
    return this.dreys.size > 0 || this.core.sessionCount > 0;
  }

  private lookForUse(): void {
    if (!this.used) {
      this.deps.unused();
    }
  }
}
