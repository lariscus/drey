import type { Socket } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import type { HostCommand, HostNotice } from '../pty-host/host-messages';

/**
 * What goes over the pipe of the terminal host: one JSON text per line, both ways. A Drey and a host of different
 * versions meet here, for the host outlives an update: a member may be added, none changed or taken away. A change that
 * needs more raises the number, and then the two leave each other alone.
 */
export const HOST_PROTOCOL = 1;

/** `drey` uses terminals of its own data folder (`owner`), `service` shows them all and may end the host. */
export type HostHello = { readonly type: 'hello'; readonly key: string } & ({ readonly role: 'drey'; readonly owner: string } | { readonly role: 'service' });

/** A terminal that runs in the host, or ended while nobody looked. */
export interface FoundSession {
  readonly sessionId: string;
  readonly pid: number;
  readonly file: string;
  readonly folder: string;
  readonly requestedAt: number;
  /** The newest part of what it printed. */
  readonly replay: string;
  readonly exitCode?: number;
}

/** What a Drey finds when it connects: its terminals, and what its earlier ones asked to keep beside them. */
export interface FoundTerminals {
  readonly sessions: readonly FoundSession[];
  readonly states: readonly unknown[];
}

export type HostGreeting = { readonly type: 'welcome'; readonly protocol: number; readonly startedAt: number } & FoundTerminals;

/** One running terminal as the service shows it. */
export interface ListedTerminal {
  readonly sessionId: string;
  readonly folder: string;
}

/** `farewell`, from the service: it ends the host from outside now, and the Dreys have to hear that this is no crash. */
export type ToHost = HostHello | HostCommand | { readonly type: 'state'; readonly state: unknown } | { readonly type: 'farewell' };
/** `leaving`: the host was told to end, so its end is no crash. */
export type FromHost = HostGreeting | HostNotice | { readonly type: 'leaving' } | { readonly type: 'running'; readonly terminals: readonly ListedTerminal[] };

export function sendLine(socket: Socket, message: ToHost | FromHost): void {
  if (!socket.destroyed && socket.writable) {
    socket.write(`${JSON.stringify(message)}\n`);
  }
}

/** Hands on each message of the other side; a line that is none is left out. */
export function onLines(socket: Socket, hear: (message: { readonly type?: unknown }) => void): void {
  const decoder = new StringDecoder('utf8');
  let rest = '';
  socket.on('data', (bytes: Buffer) => {
    const lines = (rest + decoder.write(bytes)).split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      const message = parsed(line);
      if (message !== null) {
        hear(message);
      }
    }
  });
}

function parsed(line: string): { readonly type?: unknown } | null {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null ? value : null;
  } catch {
    return null;
  }
}
