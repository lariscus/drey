import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { networkInterfaces } from 'node:os';

/*
 * The private-address guard (ADR-0063): the model must never probe the
 * machine or its LAN through web_fetch. A URL is checked per hop (the
 * redirect loop is manual, so every Location is guarded before it is
 * followed): literal IPs against the ranges below, `localhost` /
 * `*.localhost` / `*.local` / `*.internal` without a lookup, and every
 * other name through a DNS lookup that refuses when ANY resolved
 * address is private (`all: true`, so a CNAME chain is covered). The
 * answer that was checked is what the request connects to
 * (`bound-fetch.ts`), so a second, different answer changes nothing.
 */

/** What one name lookup answers: every address the name resolves to. */
export type AddressLookup = (host: string) => Promise<{ address: string }[]>;

/** `dns.lookup(host, { all: true })` — every A/AAAA record of the name. */
export const defaultLookup: AddressLookup = (host) => dnsLookup(host, { all: true });

/** Brackets off an IPv6 hostname (`URL.hostname` keeps them). */
function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/**
 * What is not the public internet. A mapped address (`::ffff:a.b.c.d`, however it is written) is judged by the IPv4
 * ranges; every other IPv6 form that carries an IPv4 address inside is refused whole.
 */
const PRIVATE_V4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], // this computer
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // shared address space (CGNAT, overlay networks)
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local
  ['172.16.0.0', 12],
  ['192.0.0.0', 24], // protocol assignments
  ['192.168.0.0', 16],
  ['198.18.0.0', 15], // network tests
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, the broadcast address included
];
const PRIVATE_V6: readonly (readonly [string, number])[] = [
  ['::', 96], // unspecified, loopback, IPv4-compatible
  ['::ffff:0:0:0', 96], // IPv4-translated
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48], // NAT64 of a local network
  ['2001::', 32], // Teredo
  ['2002::', 16], // 6to4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local
  ['ff00::', 8], // multicast
];

const PRIVATE = new BlockList();
PRIVATE_V4.forEach(([net, prefix]) => PRIVATE.addSubnet(net, prefix, 'ipv4'));
PRIVATE_V6.forEach(([net, prefix]) => PRIVATE.addSubnet(net, prefix, 'ipv6'));

/** Whether a literal IP address, in any spelling, is in a range the model must not reach. False for a name. */
export function isPrivateAddress(host: string): boolean {
  return isIn(PRIVATE, host);
}

function isIn(list: BlockList, host: string): boolean {
  // A lookup may answer a link-local address with its zone (`fe80::1%12`).
  const bare = stripBrackets(host).replace(/%.*$/, '');
  const family = isIP(bare);
  return family !== 0 && list.check(bare, family === 4 ? 'ipv4' : 'ipv6');
}

/** A home gets a network of this size; the systems name a single address of it with 128. */
const LARGEST_V6_PREFIX = 64;

/**
 * This computer's own addresses and the networks they are in, public ones too: with IPv6 every device of a home has a
 * public address, and a program that listens on all of them answers there.
 */
export function ownNetworks(interfaces: ReturnType<typeof networkInterfaces>): BlockList {
  const own = new BlockList();
  // The private ranges are closed as a whole; the 64 bits around `::1` would hold every IPv4 address written as IPv6.
  for (const { address, family, cidr } of Object.values(interfaces).flatMap((one) => one ?? []).filter((one) => !isPrivateAddress(one.address))) {
    const [type, largest] = family === 'IPv4' ? (['ipv4', 32] as const) : (['ipv6', LARGEST_V6_PREFIX] as const);
    const prefix = Number(cidr?.split('/')[1] ?? largest);
    own.addSubnet(address.replace(/%.*$/, ''), Math.min(prefix, largest), type);
  }
  return own;
}

/** Whether a NAME is refused without a lookup: the machine's own names and those of its network. */
export function isLocalName(host: string): boolean {
  // `localhost.` is the same name, written from the root.
  const bare = host.toLowerCase().replace(/\.$/, '');
  return (
    // A name without a dot is one of the network at hand (`nas`), `localhost` too.
    !bare.includes('.') ||
    bare.endsWith('.localhost') ||
    bare.endsWith('.local') ||
    bare.endsWith('.internal')
  );
}

/** Why a URL may not be fetched, or the addresses its name was checked with (none for a literal address). */
export type CheckedUrl = { readonly refused: string; readonly local: boolean } | { readonly addresses: readonly string[] };

/** `own`: the networks this computer is in now. Throws only when the lookup fails. */
export async function checkAddress(url: URL, lookup: AddressLookup, own: BlockList): Promise<CheckedUrl> {
  const host = stripBrackets(url.hostname.toLowerCase());
  const isLocal = (address: string): boolean => isPrivateAddress(address) || isIn(own, address);
  if (isLocal(host)) {
    return { refused: `${url.href} is an address of the machine itself or its local network, and web_fetch does not reach it.`, local: true };
  }
  if (isIP(host) !== 0) {
    return { addresses: [] };
  }
  if (isLocalName(host)) {
    return { refused: `${url.href} is a local name, and web_fetch does not reach it.`, local: true };
  }
  const addresses = (await lookup(host)).map((record) => record.address);
  if (addresses.length === 0) {
    return { refused: `${url.href} has no address.`, local: false };
  }
  if (addresses.some(isLocal)) {
    return { refused: `${url.href} resolves to an address of the local network, and web_fetch does not reach it.`, local: true };
  }
  return { addresses };
}
