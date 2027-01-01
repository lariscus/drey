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
  /** What each Drey asked to keep beside its terminals. */
  private readonly states = new Map<string, unknown>();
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
        const found = { ...rest, replay: this.history.text(one.sessionId) };
        if (one.exitCode !== undefined) {
          this.forget(one.sessionId);
        }
        return found;
      });
    return { sessions, state: this.states.get(owner) ?? null };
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
      this.states.set(owner, message.state);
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
    one.client?.send(notice);
    if (notice.type === 'exit') {
      this.changed();
    }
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

  private lookForUse(): void {
    if (this.dreys.size === 0 && this.core.sessionCount === 0) {
      this.deps.unused();
    }
  }
}
