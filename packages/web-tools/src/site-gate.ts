import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { SitePass, SiteRefusal, SiteRuling, TabPass, TabRuling } from '../../../shared/plugin-api/web-tabs';
import { checkAddress, defaultLookup, isLocalName, isPrivateAddress, ownNetworks, type AddressLookup } from './address-guard';
import { isBlocked, type BlockedList } from './blocked-sites';

export interface SiteGateDeps {
  readonly lookup?: AddressLookup;
  /** This computer's addresses, read at each check: it changes its network while Drey runs. */
  readonly interfaces?: typeof networkInterfaces;
  /** The addresses of a site a test serves itself; null for every other one. A shipped Drey has none (`electron/web-tabs/`). */
  readonly testSite?: (url: URL) => readonly string[] | null;
  /** Whether this computer reaches the address through a proxy, which then looks up names this computer does not know. */
  readonly proxied?: (address: string) => Promise<boolean>;
  /** The owner's list, read at each check. Without it nothing is on a list. */
  readonly blocked?: () => Promise<BlockedList>;
  /** The ports Drey's own local pages and doors answer on now; null when they cannot be learnt. */
  readonly dreyPorts?: () => Promise<ReadonlySet<number> | null>;
}

const WEB = /^(https?|wss?):$/;

/**
 * The one decision about sites (ADR-0063, ADR-0177): `web_fetch` asks it for every hop, the Assistant's tabs for every
 * connection and every request, and whatever reads or points at a page the owner has open before and after. The owner's
 * list comes first, before any other rule.
 */
export class SiteGate {
  private readonly lookup: AddressLookup;
  private readonly interfaces: typeof networkInterfaces;

  constructor(private readonly deps: SiteGateDeps = {}) {
    this.lookup = deps.lookup ?? defaultLookup;
    this.interfaces = deps.interfaces ?? networkInterfaces;
  }

  async check(address: string): Promise<SiteRuling> {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (url === null || !WEB.test(url.protocol)) {
      return { refused: `${address} is not a web address.`, why: 'no-web-address' };
    }
    const closed = await this.closedByOwner(address);
    if (closed !== null) {
      return closed;
    }
    const testSite = this.deps.testSite?.(url) ?? null;
    return testSite === null ? this.byAddress(url) : { pass: pass(url, testSite) };
  }

  /** Whether the addresses the name has lie in the web, and not here or in his network. */
  private async byAddress(url: URL): Promise<SiteRuling> {
    try {
      const checked = await checkAddress(url, this.lookup, ownNetworks(this.interfaces()));
      if ('refused' in checked && !checked.local && (await this.onlyProxyKnows(url))) {
        return { pass: pass(url, []) };
      }
      if ('refused' in checked) {
        return { refused: checked.refused, why: checked.local ? 'local' : 'no-address' };
      }
      return { pass: pass(url, checked.addresses.length > 0 ? checked.addresses : literal(url)) };
    } catch (error) {
      if (await this.onlyProxyKnows(url)) {
        return { pass: pass(url, []) };
      }
      return { refused: `could not fetch ${url.href}: ${error instanceof Error ? error.message : String(error)}`, why: 'no-address' };
    }
  }

  /** For a name without an address here. Whoever connects then has no address either, so there is no way past the proxy. */
  private async onlyProxyKnows(url: URL): Promise<boolean> {
    return (await this.deps.proxied?.(url.href).catch(() => false)) ?? false;
  }

  /** About a page the owner has open. Nothing is looked up: the page is there already. */
  async checkTab(address: string): Promise<TabRuling> {
    const url = URL.canParse(address) ? new URL(address) : null;
    if (url === null || !/^https?:$/.test(url.protocol)) {
      return { refused: 'This tab shows no page of the web.', why: 'no-web-address' };
    }
    const closed = await this.closedByOwner(address);
    if (closed !== null) {
      return closed;
    }
    if (await this.isDreys(url)) {
      return { refused: SITE_CLOSED, why: 'drey' };
    }
    return { pass: Object.freeze({ url: address }) as unknown as TabPass };
  }

  private async closedByOwner(address: string): Promise<SiteRefusal | null> {
    const list = await this.list();
    if ('sites' in list) {
      return isBlocked(address, list.sites) ? { refused: SITE_CLOSED, why: 'blocked' } : null;
    }
    const line = list.fault === 'line' ? { line: list.line } : {};
    return { refused: `The owner's list of blocked sites cannot be used${list.fault === 'line' ? ` (line ${list.line})` : ''}, so no page and no tab is read. Tell the owner.`, why: 'list', ...line };
  }

  private async list(): Promise<BlockedList> {
    try {
      return (await this.deps.blocked?.()) ?? { sites: new Set() };
    } catch {
      return { fault: 'unreadable' };
    }
  }

  /** By the port alone: this computer has more names and addresses than anybody can list. */
  private async isDreys(url: URL): Promise<boolean> {
    if (this.deps.dreyPorts === undefined) {
      return false;
    }
    const ports = await this.deps.dreyPorts().catch(() => null);
    if (ports !== null) {
      return ports.has(Number(url.port || (url.protocol === 'https:' ? 443 : 80)));
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    return url.port !== '' || isPrivateAddress(host) || (isIP(host) === 0 && isLocalName(host));
  }
}

const SITE_CLOSED = 'This site is closed.';

/** The only place a pass to the network is made. */
const pass = (url: URL, addresses: readonly string[]): SitePass => Object.freeze({ url: url.href, addresses }) as unknown as SitePass;

/** The address a URL names without a name. */
function literal(url: URL): readonly string[] {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isIP(host) === 0 ? [] : [host];
}
