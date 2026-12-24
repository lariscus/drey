/**
 * Whether a Blender at `host:port` runs on this computer. The add-on hands pictures and renders over as files and an
 * import names a file, so only such a Blender can take or deliver them.
 */
import os from 'node:os';

/** This computer's own names and addresses, lower case. */
function ownNames(): string[] {
  const addresses = Object.values(os.networkInterfaces()).flatMap((entries) => (entries ?? []).map((entry) => entry.address));
  return [os.hostname(), ...addresses].map((name) => name.toLowerCase());
}

export function isThisComputer(address: string, names: readonly string[] = ownNames()): boolean {
  const host = address
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host) || names.includes(host);
}
