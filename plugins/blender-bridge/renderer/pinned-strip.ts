// i18n: catalog
/**
 * The strip pinned above Pia's thread (board "Pia steers Blender"): the
 * newest picture with where and when it came from, whether it goes with the
 * next turn, a Remove button, and the drop zone for a screenshot.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el, iconButton, messageOf, type Bridge } from './dom';
import type { Translate } from './i18n';
import { pictureLine } from './picture-line';
import type { BridgeState } from './state';

function imageFile(event: DragEvent): boolean {
  const items = Array.from(event.dataTransfer?.items ?? []);
  return items.some((item) => item.kind === 'file' && (item.type === '' || item.type.startsWith('image/')));
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error(String(reader.error)));
    reader.readAsDataURL(file);
  });
}

export function mountPinned(api: DreyPluginApi, t: Translate, bridge: Bridge, state: BridgeState, host: HTMLElement): () => void {
  host.classList.add('bb-pinned');
  const fail = (error: unknown): void => void api.ui.toast({ text: t('blender_bridge.toast.failed', { message: messageOf(error) }), kind: 'error' });

  const draw = (): void => {
    // What waits for Pia comes first: the panel above shows the newest picture anyway.
    const picture = state.picture?.waiting ?? state.picture;
    host.replaceChildren();
    if (picture === null) {
      return;
    }
    const strip = el('div', 'bb-strip');
    const img = el('img', 'bb-thumb');
    img.src = picture.src;
    img.alt = '';
    const text = el('div', 'bb-strip-text');
    text.append(el('div', undefined, pictureLine(api, t, picture)));
    if (picture.unsent) {
      text.append(el('div', 'bb-quiet', t('blender_bridge.target.goes_next')));
    }
    const remove = iconButton(api, 'x', t('blender_bridge.target.remove'), () => void bridge.call('clearPicture').catch(fail));
    strip.append(img, text, remove);
    host.append(strip);
  };

  const panel = host.parentElement ?? host;
  let depth = 0;
  const drop = el('div', 'bb-drop', t('blender_bridge.target.drop'));
  const showDrop = (on: boolean): void => {
    if (on) {
      host.prepend(drop);
    } else {
      depth = 0;
      drop.remove();
    }
  };
  const onEnter = (event: DragEvent): void => {
    if (imageFile(event)) {
      depth++;
      showDrop(true);
    }
  };
  const onOver = (event: DragEvent): void => {
    if (imageFile(event)) {
      event.preventDefault();
    }
  };
  const onLeave = (): void => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) {
      showDrop(false);
    }
  };
  const onDrop = (event: DragEvent): void => {
    const file = Array.from(event.dataTransfer?.files ?? []).find((f) => f.type.startsWith('image/'));
    showDrop(false);
    if (file === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void readBase64(file)
      .then((base64) => bridge.call('dropPicture', { base64, mediaType: file.type }))
      .then((picture) => state.setPicture(picture))
      .catch(fail);
  };
  const listeners: [string, EventListener][] = [
    ['dragenter', onEnter as EventListener],
    ['dragover', onOver as EventListener],
    ['dragleave', onLeave],
    ['drop', onDrop as EventListener],
  ];
  listeners.forEach(([name, fn]) => panel.addEventListener(name, fn, true));

  const off = state.onPicture(draw);
  draw();
  void state.refreshPicture().catch(() => undefined);
  return () => {
    off();
    listeners.forEach(([name, fn]) => panel.removeEventListener(name, fn, true));
    drop.remove();
    host.replaceChildren();
    host.classList.remove('bb-pinned');
  };
}
