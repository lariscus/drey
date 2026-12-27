/**
 * How the gate reaches a site that may be opened: directly, at an address it was checked with, or through the proxy
 * Chromium itself would take for it. A proxy gets the name, for it looks names up itself.
 */
import type { Socket } from 'node:net';
import type { SitePass } from '../../../../shared/plugin-api/web-tabs.js';
import type { AskWay } from '../../../../shared/node/system-way.js';
import { connectTo, openSocket } from './checked-connection.js';
import type { NoDoor, ProxyDoor } from './proxy-door.js';

/** `proxy`: the connection ends there, and wants whole addresses; null: at the site, or in a tunnel to it. */
export interface Reached {
  readonly socket: Socket;
  readonly proxy: string | null;
}

export interface OnwardDeps {
  readonly way: AskWay;
  readonly door: Pick<ProxyDoor, 'tunnel' | 'loggedIn'>;
  /** What became of a site behind a proxy; null: it was reached. */
  readonly stopped: (address: string, why: NoDoor | null) => void;
}

export class Onward {
  /** The proxies that asked for a login. */
  private readonly asking = new Set<string>();

  constructor(private readonly deps: OnwardDeps) {}

  /** `tunnel`: the bytes go through unread; otherwise one request of plain `http:`. */
  async reach(pass: SitePass, tunnel: boolean, within: number): Promise<Reached | null> {
    const { proxies, direct } = await this.deps.way(pass.url);
    const usable = proxies.filter((proxy) => proxy.startsWith('http:'));
    for (const proxy of usable) {
      const got = await this.through(proxy, new URL(pass.url), tunnel, within);
      if (typeof got !== 'string') {
        this.deps.stopped(pass.url, null);
        return { socket: got, proxy: tunnel ? null : proxy };
      }
      this.deps.stopped(pass.url, got);
      if (got !== 'unreachable') {
        return null; // its answer holds: Chromium asks the next one only where nobody answers
      }
    }
    if (usable.length < proxies.length) {
      this.deps.stopped(pass.url, 'refused'); // of a kind the gate does not speak: it may well be there, so nothing goes past it
      return null;
    }
    const socket = direct ? await connectTo(pass, within) : null;
    return socket === null ? null : { socket, proxy: null };
  }

  /** The proxy answered a request with the question for a login. True: it is worth asking once more. */
  asked(proxy: string, address: string): boolean {
    const isNew = !this.asking.has(proxy);
    this.asking.add(proxy);
    this.deps.stopped(address, isNew ? null : 'login');
    return isNew;
  }

  private async through(proxy: string, url: URL, tunnel: boolean, within: number): Promise<Socket | NoDoor> {
    if (tunnel) {
      return this.deps.door.tunnel(proxy, url);
    }
    if (this.asking.has(proxy)) {
      return this.deps.door.loggedIn(proxy, url);
    }
    const { hostname, port } = new URL(proxy);
    return (await openSocket(hostname.replace(/^\[|\]$/g, ''), Number(port || 80), within)) ?? 'unreachable';
  }
}
