import { expect, it } from 'vitest';
import { networkNow } from './near-computers';

const at = (address: string, internal = false): object => ({ address, internal, family: address.includes(':') ? 'IPv6' : 'IPv4' });
const now = (...list: object[]): string => networkNow({ WLAN: list } as never);

it('the network is another one with another address, but not with a new second half of a long one', () => {
  const home = now(at('192.168.1.7'), at('2a02:908:1:2:aaaa::1'), at('127.0.0.1', true));
  expect(now(at('2a02:908:1:2:bbbb:1:2:3'), at('2a02:908:1:2:aaaa::1'), at('192.168.1.7'))).toBe(home);
  expect([now(at('192.168.2.7'), at('2a02:908:1:2:aaaa::1')), now(at('192.168.1.7'), at('2a02:908:9:2:aaaa::1')), now()]).not.toContain(home);
});
