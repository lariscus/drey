import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { SitePass, SiteRuling } from '../../../shared/plugin-api/web-tabs';
import { checkAddress, defaultLookup, ownNetworks, type AddressLookup } from './address-guard';

export interface SiteGateDeps {
  readonly lookup?: AddressLookup;
  /** This computer's addresses, read at each check: it changes its network while Drey runs. */
  readonly interfaces?: typeof networkInterfaces;
  /** The addresses of a site a test serves itself; null for every other one. A shipped Drey has none (`electron/web-tabs/`). */
  readonly testSite?: (url: URL) => readonly string[] | null;
}

const WEB = /^(https?|wss?):$/;

/**
 * The one decision about sites (ADR-0063): `web_fetch` asks it for every hop, the Assistant's tabs for every connection
 * and every request. A list of sites the owner closes belongs in here and nowhere else.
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
    const testSite = this.deps.testSite?.(url) ?? null;
    if (testSite !== null) {
      return { pass: pass(url, testSite) };
    }
    try {
      const checked = await checkAddress(url, this.lookup, ownNetworks(this.interfaces()));
      if ('refused' in checked) {
        return { refused: checked.refused, why: checked.local ? 'local' : 'no-address' };
      }
      return { pass: pass(url, checked.addresses.length > 0 ? checked.addresses : literal(url)) };
    } catch (error) {
      return { refused: `could not fetch ${url.href}: ${error instanceof Error ? error.message : String(error)}`, why: 'no-address' };
    }
  }
}

/** The only place a pass is made. */
const pass = (url: URL, addresses: readonly string[]): SitePass => Object.freeze({ url: url.href, addresses }) as unknown as SitePass;

/** The address a URL names without a name. */
function literal(url: URL): readonly string[] {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return isIP(host) === 0 ? [] : [host];
}
