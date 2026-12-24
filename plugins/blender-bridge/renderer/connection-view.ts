// i18n: catalog
/**
 * The two ways the connection can fail, drawn the same in both panels:
 * one plain sentence with Retry (`ui.state`), then a quiet detail line
 * (board "when Blender is not there, an old add-on").
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { StatusView } from '../shared/ipc';
import { el } from './dom';
import type { Translate } from './i18n';

export function connectionProblem(api: DreyPluginApi, t: Translate, status: StatusView | null, retry: () => void): HTMLElement | null {
  if (status === null || status.state === 'connected') {
    return null;
  }
  const incompatible = status.state === 'incompatible';
  const box = el('div', 'bb-problem');
  box.append(
    api.ui.state({
      kind: 'failed',
      text: t(incompatible ? 'blender_bridge.incompatible.text' : 'blender_bridge.offline.text'),
      action: { label: t('blender_bridge.offline.retry'), icon: 'refresh-cw', run: retry },
    }),
  );
  const detail = el('div', 'bb-detail');
  if (status.state === 'incompatible') {
    detail.append(el('p', undefined, t('blender_bridge.incompatible.detail', { protocol: status.protocol, needs: status.needs })));
    if (status.missing.length > 0) {
      detail.append(el('p', undefined, t('blender_bridge.incompatible.missing', { commands: status.missing.join(', ') })));
    }
  } else {
    detail.append(el('p', undefined, t('blender_bridge.offline.detail', { address: status.address })));
  }
  box.append(detail);
  return box;
}

/** The panel head's status text. */
export function statusText(t: Translate, status: StatusView | null): string | null {
  if (status === null) {
    return null;
  }
  switch (status.state) {
    case 'connected':
      return status.tested ? t('blender_bridge.status.connected', { version: status.blender }) : t('blender_bridge.status.untested', { protocol: status.protocol });
    case 'offline':
      return t('blender_bridge.status.offline');
    case 'incompatible':
      return t('blender_bridge.status.incompatible');
  }
}
