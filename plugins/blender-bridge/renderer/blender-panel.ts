// i18n: catalog
/**
 * The Blender panel (board "the Blender and Properties panels"): the scene,
 * the viewport picture with its time, Proof render; Refresh image, Live image
 * and Settings in the header.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { connectionProblem, statusText } from './connection-view';
import { el, iconButton, messageOf, textButton } from './dom';
import type { Translate } from './i18n';
import { LiveImage } from './live-image';
import { pictureLine } from './picture-line';
import type { BridgeState } from './state';

export const PANEL_ICON = 'monitor';

export function registerBlenderPanel(api: DreyPluginApi, t: Translate, state: BridgeState): { unregister: () => void; dispose: () => void } {
  const live = new LiveImage(api, () => state.look());
  const fail = (error: unknown): void => void api.ui.toast({ text: t('blender_bridge.toast.failed', { message: messageOf(error) }), kind: 'error' });
  const refresh = (): void => void state.look().catch(fail);

  const unregister = api.ui.registerWidget({
    id: 'blender',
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
      // The Assistant has no target switcher (req-585): the owner's click selects the Blender conversation.
      const talk = (): void => {
        api.conversations.select('blender-bridge.blender');
        api.ui.revealWidget('assistant');
      };
      const talkButton = iconButton(api, 'message-circle', t('blender_bridge.panel.talk'), talk);
      const syncTalk = (): void => {
        talkButton.disabled = !api.conversations.piaOn();
        talkButton.title = talkButton.disabled ? t('blender_bridge.panel.talk_off') : t('blender_bridge.panel.talk');
      };
      syncTalk();
      const offPia = api.conversations.onPiaChange(syncTalk);
      host.append(
        talkButton,
        iconButton(api, 'refresh-cw', t('blender_bridge.panel.refresh'), refresh),
        liveButton,
        iconButton(api, 'settings', t('blender_bridge.panel.settings'), () => api.commands.run('settings.open', { category: 'blender-bridge' })),
      );
      const offLive = live.onChange(syncLive);
      return () => {
        offPia();
        offLive();
      };
    },
    mount: (body) => mountBody(api, t, state, live, body, fail),
  });
  return { unregister, dispose: () => live.dispose() };
}

function mountBody(api: DreyPluginApi, t: Translate, state: BridgeState, live: LiveImage, body: HTMLElement, fail: (e: unknown) => void): () => void {
  body.classList.add('bb-panel');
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
    body.replaceChildren();
    api.ui.refreshStatus();
    const problem = connectionProblem(api, t, state.status, retry);
    if (problem !== null) {
      body.append(problem);
      return;
    }
    if (state.status === null) {
      return;
    }
    body.append(scenePicker(), pictureView());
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

  const pictureView = (): HTMLElement => {
    const wrap = el('div', 'bb-view');
    const picture = state.picture;
    if (picture !== null) {
      const img = el('img', 'bb-picture');
      img.src = picture.src;
      img.alt = '';
      wrap.append(img, el('div', 'bb-caption', pictureLine(api, t, picture)));
    }
    if (state.status?.state === 'connected' && !state.status.sharesFiles) {
      wrap.append(el('div', 'bb-caption', t('blender_bridge.error.elsewhere', { address: state.status.address })));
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
    wrap.append(proof);
    return wrap;
  };

  const offs = [state.onStatus(draw), state.onPicture(() => !rendering && draw()), state.onProps(draw)];
  draw();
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
