/** Chromium as the one who asks through a {@link ProxyDoor}: a store of its own in memory, without cookies or a page. */
import { net, session } from 'electron';
import type { Caller } from './proxy-door.js';

const PARTITION = 'assistant-proxy-login';

export const chromiumCaller = (): Caller => ({
  ready: (port) => session.fromPartition(PARTITION).setProxy({ mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>' }),
  ask: (method, url, gaveUp) => {
    // Nobody hears its `login`: Chromium gives Windows' own login by itself, and any other one is not given.
    const request = net.request({ method, url, session: session.fromPartition(PARTITION), credentials: 'omit', cache: 'no-store', redirect: 'manual', referrerPolicy: 'no-referrer' });
    request.on('error', gaveUp);
    request.on('redirect', gaveUp);
    request.on('response', (answer) => {
      answer.on('data', () => undefined);
      answer.on('error', () => undefined); // where the proxy refuses, the error comes behind its answer
      gaveUp();
    });
    request.end();
    return request;
  },
});
