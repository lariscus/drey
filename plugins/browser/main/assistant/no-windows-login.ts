/**
 * Chromium signs in with the Windows account by itself where Windows counts a site to the intranet, and the setting of
 * Electron for it holds for every store at once, the owner's own tabs included. So in this store an answer that asks
 * for that login is dropped before Chromium answers it. The question of a proxy (407) is another one.
 *
 * Chromium shows nobody the sockets of a service worker or a shared one. Service workers therefore get a rule that
 * lets them open none, and shared workers, which a page can also make out of its own text, are off (`SHARED_WORKERS`).
 */
import type { Session } from 'electron';

/** For `disableBlinkFeatures` of a tab with such a store. */
export const SHARED_WORKERS = 'SharedWorker';
// i18n-ignore -- words of the protocol
const NO_SOCKETS = 'connect-src http: https: data: blob:';

const isNamed = (name: string) => ([one]: readonly [string, unknown]): boolean => one.toLowerCase() === name;

/** Whether an answer asks for the Windows login. */
export function asksWindows(status: number, heads: Readonly<Record<string, readonly string[]>>): boolean {
  return status === 401 && Object.entries(heads).filter(isNamed('www-authenticate')).some(([, values]) => values.some((value) => /\b(negotiate|ntlm)\b/i.test(value)));
}

/** `dropped`: a page itself, no part of one. */
export function noWindowsLogin(store: Pick<Session, 'webRequest'>, dropped: (address: string) => void): void {
  const workers = new Set<number>();
  store.webRequest.onBeforeSendHeaders(({ id, requestHeaders }, go) => {
    if (Object.entries(requestHeaders).some(isNamed('service-worker'))) {
      workers.add(id);
    }
    go({});
  });
  store.webRequest.onErrorOccurred(({ id }) => void workers.delete(id));
  store.webRequest.onHeadersReceived(({ id, url, resourceType, statusCode, statusLine, responseHeaders = {} }, go) => {
    const isWorker = workers.delete(id);
    if (asksWindows(statusCode, responseHeaders)) {
      if (resourceType === 'mainFrame') {
        dropped(url);
      }
      go({ cancel: true });
    } else if (isWorker) {
      const name = Object.keys(responseHeaders).find((one) => one.toLowerCase() === 'content-security-policy') ?? 'Content-Security-Policy';
      go({ statusLine, responseHeaders: { ...responseHeaders, [name]: [...(responseHeaders[name] ?? []), NO_SOCKETS] } });
    } else {
      go({});
    }
  });
}
