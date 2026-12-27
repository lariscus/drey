/** How this computer reaches an address: over the proxies its settings or its PAC file name for it, or directly. */
import type { Session } from 'electron';

export interface SystemWay {
  /** To try one after the other, as `proxyRules` writes them (`http://proxy.corp:8080`); empty: no proxy is named. */
  readonly proxies: readonly string[];
  /** Whether it may go without a proxy once none of these is there. */
  readonly direct: boolean;
}
export type AskWay = (address: string) => Promise<SystemWay>;

const KINDS: Readonly<Record<string, string>> = { PROXY: 'http', HTTPS: 'https', SOCKS: 'socks4', SOCKS4: 'socks4', SOCKS5: 'socks5' };

/** Chromium's answer (`PROXY a:8080;DIRECT`) up to the first `DIRECT`, behind which nothing is ever tried. */
export function readWay(answer: string): SystemWay {
  const proxies: string[] = [];
  for (const entry of answer.split(';')) {
    const [kind = '', at = ''] = entry.trim().split(/\s+/);
    if (kind.toUpperCase() === 'DIRECT') {
      return { proxies, direct: true };
    }
    const scheme = KINDS[kind.toUpperCase()];
    if (scheme !== undefined && at !== '') {
      proxies.push(`${scheme}://${at}`);
    }
  }
  return { proxies, direct: false };
}

/** Asks Chromium, which reads the settings of the system and runs its PAC file. */
export const systemWay = (store: Pick<Session, 'resolveProxy'>): AskWay => (address) => store.resolveProxy(address).then(readWay, () => ({ proxies: [], direct: true }));
