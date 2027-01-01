import { connect, type Socket } from 'node:net';
import type { HostRecord } from './host-record';
import { HOST_PROTOCOL, onLines, sendLine, type HostGreeting, type HostHello, type ToHost } from './wire';

/** A host that runs answers at once; one that does not within this time hangs, and nobody waits for it. */
const GREETING_MS = 5_000;

/** A connection to the terminal host that has been greeted. */
export interface HostLink {
  readonly greeting: HostGreeting;
  send(message: ToHost): void;
  /** What came since the greeting is told first. */
  onMessage(listener: (message: { readonly type?: unknown }) => void): void;
  /** `ordered`: the host said before that it ends. */
  onClose(listener: (ordered: boolean) => void): void;
  /** Lets go of the host, which goes on. What was sent still arrives. */
  close(): void;
}

/** Connects to the host the record names; null when none answers there, or one of another protocol. */
export function meetHost(record: HostRecord, who: { readonly role: 'drey'; readonly owner: string } | { readonly role: 'service' }): Promise<HostLink | null> {
  return new Promise((resolve) => {
    const socket = connect(record.address);
    const nobody = (): void => {
      clearTimeout(timer);
      socket.destroy();
      resolve(null);
    };
    const timer = setTimeout(nobody, GREETING_MS);
    socket.once('error', nobody);
    socket.once('close', nobody);
    socket.once('connect', () => sendLine(socket, { type: 'hello', key: record.key, ...who } as HostHello));
    const link = new SocketLink(socket, (greeting) => {
      if (greeting.protocol !== HOST_PROTOCOL) {
        nobody();
        return;
      }
      clearTimeout(timer);
      socket.off('close', nobody);
      resolve(link);
    });
  });
}

class SocketLink implements HostLink {
  private greeted: HostGreeting | null = null;
  private listener: ((message: { readonly type?: unknown }) => void) | null = null;
  private early: { readonly type?: unknown }[] = [];
  private ordered = false;

  constructor(
    private readonly socket: Socket,
    onGreeting: (greeting: HostGreeting) => void,
  ) {
    onLines(socket, (message) => {
      if (this.greeted === null) {
        if (message.type === 'welcome') {
          this.greeted = message as HostGreeting;
          onGreeting(this.greeted);
        }
        return;
      }
      this.ordered ||= message.type === 'leaving';
      if (this.listener === null) {
        this.early.push(message);
      } else {
        this.listener(message);
      }
    });
  }

  get greeting(): HostGreeting {
    return this.greeted!;
  }

  send(message: ToHost): void {
    sendLine(this.socket, message);
  }

  onMessage(listener: (message: { readonly type?: unknown }) => void): void {
    this.listener = listener;
    this.early.splice(0).forEach(listener);
  }

  onClose(listener: (ordered: boolean) => void): void {
    if (this.socket.destroyed) {
      listener(this.ordered);
    } else {
      this.socket.once('close', () => listener(this.ordered));
    }
  }

  close(): void {
    this.socket.end();
  }
}
