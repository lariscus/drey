import type { MessageKey } from '../../../shared/i18n';
import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { BrowserLoadFailure } from '../shared/browser.js';

/** The host of an address, or the address itself when it has none. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** Addresses of the owner's own network: private IPv4 ranges and the names a home network gives. */
const OWN_NETWORK = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.+\.(local|lan|home\.arpa|internal))$/i;

/** A device there often serves plain http only, and an address typed without a scheme was tried over https. */
function mayServeHttpOnly(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && OWN_NETWORK.test(hostname);
  } catch {
    return false;
  }
}

/** Why a page of the Assistant's tabs did not load: Drey's own words for it (`main/assistant/`). */
const OWN_REASONS: Readonly<Record<string, MessageKey>> = {
  local: 'browser.failed.local',
  blocked: 'browser.failed.blocked',
  list: 'browser.failed.list',
  gate: 'browser.failed.gate',
  proxy: 'browser.failed.proxy',
  'proxy-login': 'browser.failed.proxy_login',
  'windows-login': 'browser.failed.windows_login',
};

/** Why a page did not load, in one sentence (Chromium names the reason `ERR_...`). */
export function loadFailureText(i18n: Pick<PluginI18nApi, 't'>, failure: BrowserLoadFailure): string {
  const host = hostOf(failure.url);
  const { reason } = failure;
  const own = OWN_REASONS[reason];
  if (own !== undefined) {
    return i18n.t(own, { host });
  }
  if (reason === 'ERR_INTERNET_DISCONNECTED') {
    return i18n.t('browser.failed.offline');
  }
  if (reason.startsWith('ERR_NAME_')) {
    return i18n.t('browser.failed.not_found', { host });
  }
  if (reason === 'ERR_CONNECTION_REFUSED') {
    return i18n.t(mayServeHttpOnly(failure.url) ? 'browser.failed.refused_local' : 'browser.failed.refused', { host });
  }
  if (reason.endsWith('TIMED_OUT')) {
    return i18n.t(mayServeHttpOnly(failure.url) ? 'browser.failed.timed_out_local' : 'browser.failed.timed_out', { host });
  }
  if (reason.startsWith('ERR_CERT_')) {
    return i18n.t('browser.failed.certificate', { host, reason });
  }
  if (reason.startsWith('ERR_SSL_')) {
    return i18n.t('browser.failed.secure', { host });
  }
  return i18n.t('browser.failed.other', { host, reason });
}
