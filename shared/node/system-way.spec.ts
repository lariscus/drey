import { describe, expect, it } from 'vitest';
import { readWay, systemWay } from './system-way';

describe('the way of the system', () => {
  it.each([
    ['DIRECT', { proxies: [], direct: true }],
    ['PROXY proxy.corp:8080', { proxies: ['http://proxy.corp:8080'], direct: false }],
    ['PROXY a.corp:1; HTTPS b.corp:2;SOCKS5 c.corp:3;DIRECT', { proxies: ['http://a.corp:1', 'https://b.corp:2', 'socks5://c.corp:3'], direct: true }],
    ['DIRECT;PROXY a.corp:1', { proxies: [], direct: true }],
    ['QUIC a.corp:1', { proxies: [], direct: false }],
  ])('reads %s', (answer, way) => expect(readWay(answer)).toEqual(way));

  it('takes no proxy where Chromium cannot say', async () => {
    expect(await systemWay({ resolveProxy: () => Promise.reject(new Error('no')) })('https://ferries.example/')).toEqual({ proxies: [], direct: true });
  });
});
