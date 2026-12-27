/** What the card of a release says (ADR-0193): his tab, or an app of his own on this computer. All of it but the reason is Drey's. */
import type { MessageKey } from '../../../shared/i18n';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TabReleaseAsk } from '../../../shared/plugin-api/web-tabs';
import { el } from './dom.js';

export const releaseTitle = ({ port }: TabReleaseAsk): MessageKey => (port === undefined ? 'assistant.release.title' : 'assistant.release.title_app');

export function releaseRows(t: DreyPluginApi['i18n']['t'], { title, reason, port }: TabReleaseAsk): HTMLElement {
  const list = el('dl', 'page-send');
  const row = (label: MessageKey, value: string, look = 'page-send-given'): void => {
    list.append(el('dt', '', t(label)), el('dd', look, value));
  };
  if (port === undefined) {
    if (title !== '') {
      row('assistant.release.tab', title);
    }
    if (reason !== '') {
      row('assistant.release.reason', reason);
    }
    row('assistant.release.does', t('assistant.release.does_site'));
    row('assistant.release.asks', t('assistant.release.asks_site'));
    row('assistant.release.ends', t('assistant.release.ends_site'));
    return list;
  }
  row('assistant.release.runs_on', t('assistant.release.this_computer', { port: String(port) }));
  row('assistant.release.does', t('assistant.release.does_app'), 'page-send-strong');
  row('assistant.release.asks', t('assistant.release.asks_app'));
  row('assistant.release.never', t('assistant.release.never_app'));
  row('assistant.release.ends', t('assistant.release.ends_app'));
  return list;
}
