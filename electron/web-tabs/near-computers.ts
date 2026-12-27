/** Which computers at hand an address means, and whether the network they are in is still the same one. */
import { networkInterfaces } from 'node:os';
import { isLocalName, isPrivateAddress } from '../../packages/web-tools/src/index';

/** A private number: what answers there cannot be changed by a name server. */
export const isHisNumber = ({ hostname }: URL): boolean => /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\.[\d.]+$|^\[f[cd][\da-f]{2}:/.test(hostname);

/** Another computer at hand, or a name of this one that is no app's: a router, a storage. */
export function isOfNetwork({ hostname }: URL): boolean {
  const host = hostname.replace(/^\[|\]$/g, '');
  return isPrivateAddress(host) || (!/^[\d.]+$|:/.test(host) && isLocalName(host));
}

/** The networks this computer is in. The second half of a long address changes by itself from day to day. */
export function networkNow(interfaces = networkInterfaces()): string {
  const all = Object.entries(interfaces).flatMap(([name, list = []]) =>
    list.flatMap(({ address, family, internal }) => (internal ? [] : [`${name} ${family === 'IPv4' ? address : address.split(':').slice(0, 4).join(':')}`])));
  return [...new Set(all)].sort().join(', ');
}
