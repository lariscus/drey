/**
 * The network of the Assistant's tabs: a store of its own (cookies, sign-ins), and one way out, the gate. The gate runs
 * only while such a tab is open. Without it nothing is loaded: the store then points at a proxy that does not exist, and
 * never at a direct connection.
 *
 * Under it lies a second check, on every request Chromium tells of: it stops a request before it leaves the page, and
 * names the reason, which the gate cannot.
 */
import { app, net, session, type Session } from 'electron';
import { systemWay } from '../../../../shared/node/system-way.js';
import type { ClosedReason, SitesCheck } from '../../../../shared/plugin-api/web-tabs.js';
import { acceptLanguagesOf } from '../accept-languages.js';
import { isAllowedInside } from '../allowed-address.js';
import { NetworkGate } from './network-gate.js';
import { noWindowsLogin } from './no-windows-login.js';
import { Onward } from './onward.js';
import { chromiumCaller } from './proxy-caller.js';
import { ProxyDoor, type NoDoor } from './proxy-door.js';
import type { SiteCookie } from './used-sites.js';

/** Cookies and storage of the Assistant's tabs, apart from the owner's own (`persist:webtab`) and from Drey's. */
export const ASSISTANT_PARTITION = 'persist:assistant-tabs';

/** Leads nowhere: `.invalid` is no name of anybody (RFC 2606). */
const NOWHERE = 'http://closed.invalid:1';
/** Chromium goes round a proxy for this computer's own names unless it is told not to. */
const NO_EXCEPTION = '<-loopback>';
/** An answer about a host is good for the requests of one page, not for longer. */
const KNOWN_MS = 5000;
const KNOWN_MOST = 500;
const GREETING_MS = 5000;
/** For the proxy of the network to open a tunnel, its login included. */
const PROXY_MS = 15_000;

export class TabNetwork {
  private made: Session | null = null;
  private gate: NetworkGate | null = null;
  private door: ProxyDoor | null = null;
  /** The hosts the proxy of the network did not lead to, and why. */
  private readonly stopped = new Map<string, NoDoor>();
  /** The hosts whose page asked for the Windows login. */
  private readonly asksWindows = new Set<string>();
  /** The address only the gate answers, asked by Drey itself before any page may ask for anything. */
  private greeting: string | null = null;
  /** Start and end of the gate, one after the other. */
  private turn: Promise<unknown> = Promise.resolve();
  private opening: Promise<boolean> | null = null;
  /** Goes up with every end: a start it overtook opens nothing any more. */
  private ends = 0;
  /** Whether the service workers of an earlier run are gone. */
  private isSwept = false;
  private readonly known = new Map<string, { readonly until: number; readonly closed: Promise<ClosedReason | null> }>();

  constructor(
    private readonly check: SitesCheck,
    private readonly died: () => void,
    /** Whether the page with this id must not post a form now. */
    private readonly stopsForm: (page: number | undefined) => boolean = () => false,
  ) {}

  get isOpen(): boolean {
    return this.gate !== null;
  }

  /** Whether pages can load; the first tab starts the gate. */
  open(): Promise<boolean> {
    this.opening ??= this.next(() => this.start(this.ends)).then((there) => {
      if (!there) {
        this.opening = null; // the next page tries again
      }
      return there;
    });
    return this.opening;
  }

  /** The last tab is closed. */
  async close(): Promise<void> {
    const gate = this.gate;
    this.ends += 1;
    this.gate = null;
    this.opening = null;
    this.known.clear();
    this.stopped.clear();
    this.asksWindows.clear();
    this.door?.close();
    gate?.close();
    await this.next(() => (this.opening === null ? this.leadNowhere() : Promise.resolve()));
  }

  /** Why this address stays closed, or null. */
  closedBecause(address: string): Promise<ClosedReason | null> {
    const url = new URL(address);
    const site = `${url.protocol}//${url.host}`;
    const now = Date.now();
    if (this.known.size > KNOWN_MOST) {
      this.known.clear();
    }
    const known = this.known.get(site);
    if (known !== undefined && known.until > now) {
      return known.closed;
    }
    const closed = this.check(address).then(
      (ruling) => ('refused' in ruling ? ruling.why : null),
      (): ClosedReason => 'no-address',
    );
    this.known.set(site, { until: now + KNOWN_MS, closed });
    return closed;
  }

  /** Why the proxy of this network did not lead to the address at the last try, or null. */
  stoppedAtProxy(address: string): NoDoor | null {
    return this.stopped.get(new URL(address).host) ?? null;
  }

  wantedWindowsLogin(address: string): boolean {
    return this.asksWindows.has(new URL(address).host);
  }

  /** The cookies a page of this address would get. */
  cookiesOf(address: string): Promise<readonly SiteCookie[]> {
    return this.store.cookies.get({ url: address });
  }

  /** Every sign-in and everything else a site left here. */
  async clear(): Promise<void> {
    await this.store.clearData();
    await this.store.clearStorageData();
    await this.store.clearCache();
    await this.store.clearAuthCache();
  }

  /** Made at the first use: Drey starts without it. */
  private get store(): Session {
    if (this.made === null) {
      this.made = session.fromPartition(ASSISTANT_PARTITION);
      this.prepare(this.made);
    }
    return this.made;
  }

  private prepare(store: Session): void {
    const languages = acceptLanguagesOf(app.getPreferredSystemLanguages());
    if (languages !== null) {
      store.setUserAgent(store.getUserAgent(), languages);
    }
    store.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
    store.setPermissionCheckHandler(() => false);
    store.on('will-download', (event) => event.preventDefault());
    noWindowsLogin(store, (address) => this.asksWindows.add(new URL(address).host));
    store.webRequest.onBeforeRequest((request, answer) => {
      if ((request.resourceType === 'mainFrame' || request.resourceType === 'subFrame') && request.method !== 'GET' && this.stopsForm(request.webContentsId)) {
        answer({ cancel: true });
        return;
      }
      void this.mayAsk(request.url).then(
        (may) => answer({ cancel: !may }),
        () => answer({ cancel: true }),
      );
    });
  }

  private next<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(work);
    this.turn = mine.catch(() => undefined);
    return mine;
  }

  private async mayAsk(address: string): Promise<boolean> {
    if (address === this.greeting) {
      return true;
    }
    if (!/^(https?|wss?):/i.test(address)) {
      return isAllowedInside(address);
    }
    return this.gate !== null && (await this.closedBecause(address)) === null;
  }

  private async start(ends: number): Promise<boolean> {
    await this.leadNowhere();
    const door = new ProxyDoor(chromiumCaller(), PROXY_MS);
    const gate = new NetworkGate({
      check: this.check,
      onward: new Onward({ way: systemWay(session.defaultSession), door, stopped: (address, why) => this.note(address, why) }),
      died: () => {
        door.close();
        this.gate = null;
        this.opening = null;
        void this.leadNowhere();
        this.died();
      },
    });
    try {
      await this.sweep();
      await gate.start();
      await this.store.setProxy({ mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${gate.port}`, proxyBypassRules: NO_EXCEPTION });
      await this.greet(gate);
      if (ends !== this.ends) {
        throw new Error('closed-meanwhile');
      }
    } catch {
      door.close();
      gate.close();
      await this.leadNowhere();
      return false;
    }
    this.gate = gate;
    this.door = door;
    return true;
  }

  /** A service worker keeps the rules it was installed with, so one of an earlier Drey may lack those of this one. */
  private async sweep(): Promise<void> {
    if (!this.isSwept) {
      await this.store.clearStorageData({ storages: ['serviceworkers'] });
      this.isSwept = true;
    }
  }

  private note(address: string, why: NoDoor | null): void {
    const { host } = new URL(address);
    if (why === null) {
      this.stopped.delete(host);
    } else {
      this.stopped.set(host, why);
    }
  }

  private async leadNowhere(): Promise<void> {
    await this.store.setProxy({ mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: NO_EXCEPTION });
    await this.store.closeAllConnections();
  }

  /**
   * Shows the store the password once, over a request of Drey's own: the store keeps it, and no page is ever asked for
   * it. A question that comes from elsewhere finds nobody here who answers.
   */
  private greet(gate: NetworkGate): Promise<void> {
    this.greeting = gate.greeting;
    return new Promise<void>((resolve, reject) => {
      const request = net.request({ url: gate.greeting, session: this.store, useSessionCookies: false });
      const late = setTimeout(() => {
        request.abort();
        reject(new Error('no-answer'));
      }, GREETING_MS);
      request.on('login', (asking, answer) => (gate.isAskedBy(asking) ? answer(gate.username, gate.password) : answer()));
      request.on('response', (response) => {
        clearTimeout(late);
        response.on('data', () => undefined);
        if (response.statusCode === 204) {
          resolve();
        } else {
          reject(new Error('refused'));
        }
      });
      request.on('error', (error) => {
        clearTimeout(late);
        reject(error);
      });
      request.end();
    }).finally(() => (this.greeting = null));
  }
}
