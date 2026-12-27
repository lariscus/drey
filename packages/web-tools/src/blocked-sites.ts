/**
 * The owner's list of sites the Assistant never reads: one site a line, `#` begins a comment. An entry covers the site
 * and everything in front of it. One line that is no site closes every page: a misspelt bank must not stand open while
 * he believes it closed.
 */
import { isIP } from 'node:net';

/** Why the list cannot be used, and so closes everything. */
export type ListFault = { readonly fault: 'line'; readonly line: number; readonly text: string } | { readonly fault: 'gone' | 'unreadable' };

export type BlockedList = { readonly sites: ReadonlySet<string> } | ListFault;

/** The site of an address as entries are compared; null for what has none (`about:blank`, `blob:`, an error page). */
export function siteOf(address: string): string | null {
  if (!URL.canParse(address)) {
    return null;
  }
  const { protocol, hostname } = new URL(address);
  if (!/^(https?|wss?):$/.test(protocol)) {
    return null;
  }
  const host = hostname.replace(/\.+$/, '');
  return host.startsWith('[') ? plainV4(host) : host === '' ? null : host;
}

/** `[::ffff:c0a8:101]` is `192.168.1.1`. */
function plainV4(host: string): string {
  const mapped = /^\[::ffff:([\da-f]{1,4}):([\da-f]{1,4})\]$/.exec(host);
  if (mapped === null) {
    return host;
  }
  const [high, low] = [parseInt(mapped[1]!, 16), parseInt(mapped[2]!, 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

const isAddress = (host: string): boolean => host.startsWith('[') || isIP(host) !== 0;

/** The site one line names, or null when it names none. */
function entryOf(said: string): string | null {
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(said);
  // A browser drops some of these, so the entry would say something else than it shows.
  // eslint-disable-next-line no-control-regex -- just these
  const site = /[\s\u0000-\u001f\u007f]/.test(said) ? null : siteOf(hasScheme ? said : `https://${said.replace(/^\*\./, '')}`);
  if (site === null) {
    return null;
  }
  if (isAddress(site)) {
    // `1234` is an address to a browser, and hardly what somebody meant by it.
    return hasScheme || /[.:]/.test(said) ? site : null;
  }
  if (!/^[a-z\d_-]+(\.[a-z\d_-]+)*$/.test(site)) {
    return null;
  }
  // An ending is missing. A name of the own network without one counts when it is written as `http://nas`.
  if (!site.includes('.') && site !== 'localhost' && !hasScheme) {
    return null;
  }
  return site.replace(/^www\.(?=.+\.)/, '');
}

export function parseBlockedSites(text: string): BlockedList {
  const sites = new Set<string>();
  for (const [index, line] of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).entries()) {
    const said = line.replace(/(^|\s)#.*$/, '').trim();
    const site = said === '' ? null : entryOf(said);
    if (site !== null) {
      sites.add(site);
    } else if (said !== '') {
      return { fault: 'line', line: index + 1, text: said };
    }
  }
  return { sites };
}

/** Whether the list closes `address`; what has no site is closed. */
export function isBlocked(address: string, sites: ReadonlySet<string>): boolean {
  const site = siteOf(address);
  if (site === null || sites.has(site)) {
    return true;
  }
  if (isAddress(site)) {
    return false;
  }
  const labels = site.split('.');
  return labels.some((_label, at) => sites.has(labels.slice(at).join('.')));
}
