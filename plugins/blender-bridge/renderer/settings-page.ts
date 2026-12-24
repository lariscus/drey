// i18n: catalog
/**
 * Settings → Blender (board "Settings → Blender"): Connection, Blender and
 * Project, three cards of the shared builder (SDK 1.87), saved on change.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { LIVE_INTERVALS, normalizeBridgeSettings, type BridgeSettings } from '../shared/settings';
import { PROJECT_FILE_PATH } from '../shared/project-file';
import type { ProjectView, StatusView } from '../shared/ipc';
import { iconButton, messageOf, type Bridge } from './dom';
import type { Translate } from './i18n';
import type { BridgeState } from './state';

interface Ctx {
  readonly api: DreyPluginApi;
  readonly t: Translate;
  readonly bridge: Bridge;
  readonly state: BridgeState;
  readonly settings: BridgeSettings;
}

const save = (ctx: Ctx, key: keyof BridgeSettings, value: string | number): void => void ctx.api.settings.set(key, value);

function outcomeText(t: Translate, status: StatusView): string {
  if (status.state === 'connected') {
    return t(status.tested ? 'blender_bridge.settings.addon_ok' : 'blender_bridge.settings.addon_untested', {
      addon: status.addon,
      protocol: status.protocol,
      version: status.blender,
    });
  }
  if (status.state === 'offline') {
    return t('blender_bridge.offline.detail', { address: status.address });
  }
  return t('blender_bridge.incompatible.detail', { protocol: status.protocol, needs: status.needs });
}

function connectionCard(ctx: Ctx): HTMLElement {
  const { api, t } = ctx;
  const card = api.ui.settings.card({ title: t('blender_bridge.settings.connection'), section: 'connection' });
  const addon = card.row({ label: t('blender_bridge.settings.addon'), key: 'blender_bridge.addon' });
  const outcome = (status: StatusView): void => {
    addon.setDescription(outcomeText(t, status));
    const line = addon.element.querySelector<HTMLElement>('.sc-desc');
    line?.classList.remove('status-ok', 'status-error');
    line?.classList.add(status.state === 'connected' ? 'status-ok' : 'status-error');
  };
  const test = (): void => {
    void ctx.state
      .refreshStatus()
      .then(outcome)
      .catch((error: unknown) => outcome({ state: 'offline', address: `${ctx.settings.host}:${ctx.settings.port}`, reason: messageOf(error) }));
  };
  addon.button({ label: t('blender_bridge.settings.test'), onClick: test });
  test();
  card.row({ label: t('blender_bridge.settings.host'), key: 'blender_bridge.host' }).text({
    value: ctx.settings.host,
    onChange: (v) => save(ctx, 'host', normalizeBridgeSettings({ host: v }).host),
  });
  card.row({ label: t('blender_bridge.settings.port'), key: 'blender_bridge.port' }).number({
    value: ctx.settings.port,
    min: 1,
    max: 65535,
    step: 1,
    onChange: (v) => save(ctx, 'port', normalizeBridgeSettings({ port: v }).port),
  });
  const risk = card.row({ label: t('blender_bridge.settings.risk'), description: t('blender_bridge.settings.risk_text'), key: 'blender_bridge.risk' });
  risk.element.classList.add('bb-risk');
  return card.element;
}

function blenderCard(ctx: Ctx): HTMLElement {
  const { api, t, bridge } = ctx;
  const card = api.ui.settings.card({ title: t('blender_bridge.settings.blender'), section: 'blender' });
  const program = card.row({ label: t('blender_bridge.settings.program'), description: t('blender_bridge.settings.program_desc'), key: 'blender_bridge.program' });
  const field = program.text({ value: ctx.settings.blender, wide: true, mono: true, onChange: (v) => save(ctx, 'blender', v.trim()) });
  program.custom(
    iconButton(api, 'folder', t('blender_bridge.settings.program.choose'), () => {
      void bridge.call('chooseProgram').then((chosen) => {
        if (typeof chosen === 'string') {
          field.value = chosen;
          save(ctx, 'blender', chosen);
        }
      });
    }),
  );
  card.row({ label: t('blender_bridge.settings.live'), key: 'blender_bridge.live' }).select({
    value: String(ctx.settings.liveSeconds),
    options: LIVE_INTERVALS.map((seconds) => ({ value: String(seconds), label: t('blender_bridge.settings.live_every', { seconds }) })),
    onChange: (v) => save(ctx, 'liveSeconds', normalizeBridgeSettings({ liveSeconds: Number(v) }).liveSeconds),
  });
  return card.element;
}

function projectCard(ctx: Ctx, redraw: () => void): HTMLElement {
  const { api, t, bridge } = ctx;
  const card = api.ui.settings.card({ title: t('blender_bridge.settings.project'), section: 'project' });
  const row = card.row({ label: t('blender_bridge.settings.project_file'), key: 'blender_bridge.project' });
  const show = (project: ProjectView): void => {
    row.setDescription(
      project.exists
        ? t('blender_bridge.settings.project_desc', { path: project.path, blend: project.blend ?? '-', scene: project.scene ?? '-' })
        : t('blender_bridge.settings.project_none'),
    );
    row.button({
      label: t(project.exists ? 'blender_bridge.settings.project_open' : 'blender_bridge.settings.project_create'),
      onClick: () => {
        if (project.exists) {
          void api.documents.open(project.path === '' ? PROJECT_FILE_PATH : project.path);
        } else {
          void bridge.call('createProject').then(redraw);
        }
      },
    });
  };
  void bridge.call('project').then(show);
  return card.element;
}

export function registerSettingsPage(api: DreyPluginApi, t: Translate, bridge: Bridge, state: BridgeState): () => void {
  return api.ui.registerSettingsPage({
    id: 'blender-bridge',
    label: t('blender_bridge.settings.label'),
    hint: t('blender_bridge.settings.hint'),
    sections: [
      { id: 'connection', label: t('blender_bridge.settings.connection') },
      { id: 'blender', label: t('blender_bridge.settings.blender') },
      { id: 'project', label: t('blender_bridge.settings.project') },
    ],
    entries: [
      { key: 'blender_bridge.addon', label: t('blender_bridge.settings.addon'), section: 'connection' },
      { key: 'blender_bridge.host', label: t('blender_bridge.settings.host'), section: 'connection' },
      { key: 'blender_bridge.port', label: t('blender_bridge.settings.port'), section: 'connection' },
      { key: 'blender_bridge.program', label: t('blender_bridge.settings.program'), section: 'blender' },
      { key: 'blender_bridge.live', label: t('blender_bridge.settings.live'), section: 'blender' },
      { key: 'blender_bridge.project', label: t('blender_bridge.settings.project_file'), section: 'project' },
    ],
    mount: (body) => {
      let disposed = false;
      const draw = async (): Promise<void> => {
        const keys: (keyof BridgeSettings)[] = ['host', 'port', 'blender', 'liveSeconds'];
        const values = await Promise.all(keys.map((key) => api.settings.get<unknown>(key).catch(() => undefined)));
        if (disposed) {
          return;
        }
        const settings = normalizeBridgeSettings(Object.fromEntries(keys.map((key, i) => [key, values[i]])));
        const ctx: Ctx = { api, t, bridge, state, settings };
        body.replaceChildren(connectionCard(ctx), blenderCard(ctx), projectCard(ctx, () => void draw()));
      };
      void draw();
      return () => {
        disposed = true;
        body.replaceChildren();
      };
    },
  });
}
