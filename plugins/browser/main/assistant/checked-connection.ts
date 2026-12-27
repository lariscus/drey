/** A connection to a site: to an address its pass was checked with, and to no other; a pass without one leads nowhere. */
import { connect, isIPv6, type Socket } from 'node:net';
import type { SitePass } from '../../../../shared/plugin-api/web-tabs.js';

const PORTS: Readonly<Record<string, number>> = { 'https:': 443, 'wss:': 443, 'http:': 80, 'ws:': 80 };

/** Null when nobody answers there in time. */
export function openSocket(host: string, port: number, within: number): Promise<Socket | null> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const failed = (): void => {
      socket.destroy();
      resolve(null);
    };
    socket.setTimeout(within, failed);
    socket.once('error', failed);
    socket.once('connect', () => {
      socket.setTimeout(0);
      socket.removeListener('timeout', failed);
      socket.removeListener('error', failed);
      resolve(socket);
    });
  });
}

/** One address after the other until one answers, IPv4 first; null when none does. */
export async function connectTo(pass: SitePass, within: number): Promise<Socket | null> {
  const url = new URL(pass.url);
  const port = url.port === '' ? (PORTS[url.protocol] ?? 0) : Number(url.port);
  for (const address of [...pass.addresses].sort((a, b) => Number(isIPv6(a)) - Number(isIPv6(b)))) {
    const socket = await openSocket(address, port, within);
    if (socket !== null) {
      return socket;
    }
  }
  return null;
}
