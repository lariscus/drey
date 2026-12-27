import type { NetworkInterfaceInfo, networkInterfaces } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { SiteGate } from './site-gate';

/** The one place that says whether a web address may be opened, for the page reader and for the Assistant's tabs. */

const to = (...addresses: string[]) => async () => addresses.map((address) => ({ address }));

describe('SiteGate', () => {
  it('lets a public name through with the addresses it was checked with', async () => {
    const ruling = await new SiteGate({ lookup: to('93.184.216.34', '2001:db8::1') }).check('https://ferries.example/fares');
    expect('pass' in ruling && ruling.pass).toMatchObject({ url: 'https://ferries.example/fares', addresses: ['93.184.216.34', '2001:db8::1'] });
  });

  it('names the address itself where the page is one', async () => {
    const lookup = vi.fn();
    const v4 = await new SiteGate({ lookup }).check('http://93.184.216.34:8080/');
    const v6 = await new SiteGate({ lookup }).check('http://[2001:db8::1]/');
    expect([v4, v6].map((one) => 'pass' in one && one.pass.addresses)).toEqual([['93.184.216.34'], ['2001:db8::1']]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    'http://127.0.0.1/', 'http://127.1/', 'http://2130706433/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://169.254.169.254/', 'http://[fe80::1]/',
    'http://192.168.1.1/', 'http://localhost:8080/', 'http://a.localhost/', 'http://nas.local/', 'http://nas/', 'http://nas./', 'ws://127.0.0.1/', 'wss://nas/',
  ])('refuses %s without a lookup', async (address) => {
    const lookup = vi.fn();
    expect(await new SiteGate({ lookup }).check(address)).toMatchObject({ why: 'local' });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('refuses a name when one of its addresses is local', async () => {
    expect(await new SiteGate({ lookup: to('93.184.216.34', '10.0.0.7') }).check('https://rebind.example/')).toMatchObject({ why: 'local' });
  });

  it.each(['file:///C:/notes.md', 'javascript:alert(1)', 'about:blank', 'not an address', ''])('refuses %s: no web address', async (address) => {
    expect(await new SiteGate({ lookup: to('93.184.216.34') }).check(address)).toMatchObject({ why: 'no-web-address' });
  });

  it('refuses what is of this computer although its address is public, and the network beside it', async () => {
    let interfaces = {} as ReturnType<typeof networkInterfaces>;
    const own = (address: string, family: 'IPv4' | 'IPv6', cidr: string | null) => ({ address, family, cidr, netmask: '', mac: '', internal: false, scopeid: 0 }) as NetworkInterfaceInfo;
    const lookup = vi.fn(to('2a02:db8:1:2::77'));
    const gate = new SiteGate({ lookup, interfaces: () => interfaces });
    const why = async (address: string): Promise<string> => {
      const ruling = await gate.check(address);
      return 'refused' in ruling ? ruling.why : 'open';
    };
    expect(await why('http://[2a02:db8:1:2::5]:4200/')).toBe('open');
    // Read at each check: a computer changes its network while Drey runs. Windows names a changing address with /128.
    interfaces = { loopback: [own('127.0.0.1', 'IPv4', '127.0.0.1/8'), own('::1', 'IPv6', '::1/128')], lan: [own('fe80::1', 'IPv6', 'fe80::1/64')], home: [own('2a02:db8:1:2::5', 'IPv6', '2a02:db8:1:2::5/128'), own('93.184.216.34', 'IPv4', '93.184.216.34/29')], odd: [own('198.51.100.9', 'IPv4', null)], none: undefined };
    for (const address of ['http://[2a02:db8:1:2::5]:4200/', 'http://[2a02:db8:1:2:aaaa::1]/', 'http://93.184.216.34/', 'http://93.184.216.33/', 'http://[::ffff:93.184.216.34]/', 'http://198.51.100.9/', 'https://home.example/']) {
      expect(await why(address), address).toBe('local');
    }
    for (const address of ['http://[2a02:db8:1:3::5]/', 'http://93.184.216.50/', 'http://198.51.100.10/']) {
      expect(await why(address), address).toBe('open');
    }
  });

  it('says so when the name has no address, and never lets it through', async () => {
    expect(await new SiteGate({ lookup: to() }).check('https://gone.example/')).toMatchObject({ why: 'no-address' });
    const failing = new SiteGate({ lookup: () => Promise.reject(new Error('ENOTFOUND')) });
    expect(await failing.check('https://gone.example/')).toMatchObject({ why: 'no-address', refused: expect.stringContaining('ENOTFOUND') });
  });
});
