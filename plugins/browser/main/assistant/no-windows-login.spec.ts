import { describe, expect, it } from 'vitest';
import { asksWindows } from './no-windows-login';

/** That Chromium then really sends nothing is for `e2e/assistant-tab-network.spec.ts`. */
describe('asksWindows', () => {
  it.each([
    [401, { 'WWW-Authenticate': ['NTLM'] }, true],
    [401, { 'www-authenticate': ['Basic realm="x"', 'Negotiate'] }, true],
    [401, { 'WWW-Authenticate': ['Basic realm="ntlm-free", Negotiate'] }, true],
    [401, { 'WWW-Authenticate': ['Basic realm="x"'] }, false],
    [407, { 'Proxy-Authenticate': ['NTLM'] }, false],
    [200, { 'WWW-Authenticate': ['NTLM'] }, false],
    [401, {}, false],
  ])('%i %o: %s', (status, heads, asks) => expect(asksWindows(status, heads)).toBe(asks));
});
