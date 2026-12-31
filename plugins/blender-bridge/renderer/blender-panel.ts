// i18n: catalog
/**
 * The Blender panel: the scene, the viewport picture with its time, Proof render,
 * then the properties (`props-section.ts`); Refresh, Live image
 * and Settings in the header.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { connectionProblem, statusText } from './connection-view';
import { el, iconButton, messageOf, textButton, type Bridge } from './dom';
import type { Translate } from './i18n';
import { LiveImage } from './live-image';
import { pictureLine } from './picture-line';
import { drawProps } from './props-section';
import type { BridgeState } from './state';

const PANEL_ICON = 'monitor';

export function registerBlenderPanel(api: DreyPluginApi, t: Translate, bridge: Bridge, state: BridgeState): { unregister: () => void; dispose: () => void } {
  const live = new LiveImage(api, () => state.look());
  const fail = (error: unknown): void => void api.ui.toast({ text: t('blender_bridge.toast.failed', { message: messageOf(error) }), kind: 'error' });
  const refresh = (): void => void Promise.all([state.look(), state.refreshProps()]).catch(fail);

  const unregister = api.ui.registerWidget({
    id: 'blender',
    aliases: ['blender-props'],
    title: t('blender_bridge.panel.title'),
    icon: PANEL_ICON,
    defaultDock: 'right',
    defaultOpen: false,
    defaultFlex: 300,
    order: 40,
    status: () => statusText(t, state.status),
    headerActions: (host) => {
      const liveButton = iconButton(api, 'play', t('blender_bridge.panel.live'), () => live.toggle());
      const syncLive = (): void => liveButton.setAttribute('aria-pressed', String(live.on));
      syncLive();
      const talk = (): void => void bridge.call('talk').catch(fail);
      const talkButton = iconButton(api, 'message-circle', t('blender_bridge.panel.talk'), talk);
      const syncTalk = (): void => {
        const piaOn = api.conversations.piaOn();
        talkButton.disabled = !piaOn || !state.connected;
        talkButton.title = t(!piaOn ? 'blender_bridge.panel.talk_off' : state.connected ? 'blender_bridge.panel.talk' : 'blender_bridge.offline.text');
      };
      syncTalk();
      const offTalk = [api.conversations.onPiaChange(syncTalk), state.onStatus(syncTalk)];
      host.append(
        talkButton,
        iconButton(api, 'refresh-cw', t('blender_bridge.panel.refresh'), refresh),
        liveButton,
        iconButton(api, 'settings', t('blender_bridge.panel.settings'), () => api.commands.run('settings.open', { category: 'blender-bridge' })),
      );
      const offLive = live.onChange(syncLive);
      return () => {
        offTalk.forEach((off) => off());
        offLive();
      };
    },
    mount: (body) => mountBody(api, t, state, live, body, fail),
  });
  return { unregister, dispose: () => live.dispose() };
}

function mountBody(api: DreyPluginApi, t: Translate, state: BridgeState, live: LiveImage, body: HTMLElement, fail: (e: unknown) => void): () => void {
  body.classList.add('bb-panel');
  // The properties by themselves: a new picture leaves a field he types in alone.
  const view = el('div', 'bb-view');
  const properties = el('div', 'bb-props');
  body.append(view, properties);
  let rendering = false;

  const retry = (): void => void state.refreshStatus().then(load).catch(() => undefined);
  const sharesFiles = (): boolean => state.status?.state === 'connected' && state.status.sharesFiles;
  const load = async (): Promise<void> => {
    if (state.connected) {
      await Promise.all([state.refreshPicture(), state.refreshProps()]);
      // The board shows the viewport when the panel opens: take a first look when there is no picture yet.
      if (state.picture === null && sharesFiles()) {
        await state.look().catch(() => undefined);
      }
    }
  };

  const draw = (): void => {
    view.replaceChildren();
    api.ui.refreshStatus();
    const problem = connectionProblem(api, t, state.status, retry);
    if (problem !== null) {
      view.append(problem);
      return;
    }
    if (state.status === null) {
      return;
    }
    view.append(scenePicker(), ...pictureView());
  };

  const scenePicker = (): HTMLElement => {
    const props = state.props;
    const select = el('select', 'bb-scene');
    select.title = t('blender_bridge.panel.scene');
    select.setAttribute('aria-label', t('blender_bridge.panel.scene'));
    for (const scene of props?.scenes ?? []) {
      const option = el('option', undefined, scene);
      option.value = scene;
      option.selected = scene === props?.scene;
      select.append(option);
    }
    select.disabled = (props?.scenes.length ?? 0) < 2;
    select.addEventListener('change', () => void state.setScene(select.value).catch(fail));
    return select;
  };

  const pictureView = (): HTMLElement[] => {
    const parts: HTMLElement[] = [];
    const picture = state.picture;
    if (picture !== null) {
      const img = el('img', 'bb-picture');
      img.src = picture.src;
      img.alt = '';
      parts.push(img, el('div', 'bb-caption', pictureLine(api, t, picture)));
    }
    if (state.status?.state === 'connected' && !state.status.sharesFiles) {
      parts.push(el('div', 'bb-caption', t('blender_bridge.error.elsewhere', { address: state.status.address })));
    }
    const proof = textButton(api, rendering ? t('blender_bridge.panel.rendering') : t('blender_bridge.panel.proof'), ['btn'], 'camera', () => {
      rendering = true;
      draw();
      void state
        .proofRender()
        .catch(fail)
        .finally(() => {
          rendering = false;
          draw();
        });
    });
    proof.disabled = rendering || !sharesFiles();
    return [...parts, proof];
  };

  const drawProperties = (): void => drawProps(api, t, state, properties);
  const drawAll = (): void => {
    draw();
    drawProperties();
  };
  const offs = [state.onStatus(drawAll), state.onPicture(() => !rendering && draw()), state.onProps(drawAll)];
  drawAll();
  live.setMounted(true);
  void state
    .refreshStatus()
    .then(load)
    .catch(() => undefined);
  return () => {
    live.setMounted(false);
    offs.forEach((off) => off());
  };
}
