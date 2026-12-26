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

  it('says so when the name has no address, and never lets it through', async () => {
    expect(await new SiteGate({ lookup: to() }).check('https://gone.example/')).toMatchObject({ why: 'no-address' });
    const failing = new SiteGate({ lookup: () => Promise.reject(new Error('ENOTFOUND')) });
    expect(await failing.check('https://gone.example/')).toMatchObject({ why: 'no-address', refused: expect.stringContaining('ENOTFOUND') });
  });
});
