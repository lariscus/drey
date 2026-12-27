import { describe, expect, it } from 'vitest';
import { isBlocked, parseBlockedSites } from './blocked-sites';

/** The owner's list of sites the Assistant never reads. */

const sitesOf = (text: string): ReadonlySet<string> => {
  const list = parseBlockedSites(text);
  if (!('sites' in list)) {
    throw new Error(`line ${JSON.stringify(list)}`);
  }
  return list.sites;
};

describe('a line of the list', () => {
  it.each([
    ['harborbank.example', 'harborbank.example'],
    ['https://www.müller-bank.example/login  # mine', 'xn--mller-bank-9db.example'],
    ['*.shop.example', 'shop.example'],
    ['//harborbank.example', 'harborbank.example'],
    ['HTTPS://User:pw@Pay.Example:8443/x', 'pay.example'],
    ['pay.example:8443', 'pay.example'],
    ['mail.post.example.', 'mail.post.example'],
    ['www.example', 'www.example'],
    ['192.168.1.1', '192.168.1.1'],
    ['http://[2001:DB8::1]/', '[2001:db8::1]'],
    ['localhost', 'localhost'],
    ['http://nas', 'nas'],
  ])('%s names a site', (line, site) => {
    expect([...sitesOf(line)]).toEqual([site]);
  });

  it.each(['harborbank', 'two words', 'har*bank.example', '*', 'ftp://files.example', 'http://', 'harbor..example', '1234', 'file:///C:/x', 'harborbank.example, other.example', '@', 'harborbank.example\u0000'])('%s names none and closes everything', (line) => {
    expect(parseBlockedSites(`# mine\r\npost.example\r\n${line}\r\n`)).toEqual({ fault: 'line', line: 3, text: line });
  });

  it('may be a comment or empty, behind the mark an editor writes at the start too', () => {
    expect(sitesOf('\uFEFF# comment\n\n   \n\t# another\n').size).toBe(0);
    expect([...sitesOf('\uFEFFpost.example # his mail\rbank.example')]).toEqual(['post.example', 'bank.example']);
  });
});

describe('an address against the list', () => {
  const sites = sitesOf(['harborbank.example', 'https://www.müller-bank.example/login', '*.shop.example', 'mail.post.example.', '192.168.1.1', 'localhost', 'http://nas'].join('\n'));

  it.each([
    'https://harborbank.example/', 'https://Online.HarborBank.Example./x', 'https://harborbank.example.:8443/', 'https://someone@harborbank.example/', 'https://www.harborbank.example/',
    'https://online.müller-bank.example/', 'https://WWW.MÜLLER-BANK.example/', 'https://harborbank\u3002example/', 'http://3232235777/', 'http://0xc0a80101/', 'http://[::ffff:192.168.1.1]/',
    'https://mail.post.example/', 'http://localhost:4300/x', 'http://nas/admin', 'wss://harborbank.example/live',
    'about:blank', 'about:srcdoc', 'blob:https://ferries.example/1', 'data:text/html,x', 'chrome-error://chromewebdata/', 'file:///C:/x.html', 'not an address', '',
  ])('%s is closed', (address) => {
    expect(isBlocked(address, sites)).toBe(true);
  });

  it.each(['https://harborbank.example@other.example/', 'https://notharborbank.example/', 'https://harborbank.example.other.example/', 'https://h\u0430rborbank.example/', 'https://post.example/', 'http://192.168.1.11/', 'https://ferries.example/?to=harborbank.example'])('%s is open', (address) => {
    expect(isBlocked(address, sites)).toBe(false);
  });
});
