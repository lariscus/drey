// i18n: catalog
/**
 * Small DOM helpers and the typed face of the plugin's IPC contract
 * (`shared/ipc.ts`) the renderer files share.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { BridgeEvents, BridgeMethods } from '../shared/ipc';

type Payload<K extends keyof BridgeMethods> = BridgeMethods[K]['payload'];

export interface Bridge {
  call<K extends keyof BridgeMethods>(method: K, ...payload: Payload<K> extends void ? [] : [Payload<K>]): Promise<BridgeMethods[K]['result']>;
  on<K extends keyof BridgeEvents>(event: K, listener: (data: BridgeEvents[K]) => void): () => void;
}

export function makeBridge(api: DreyPluginApi): Bridge {
  return {
    call: (method, ...payload) => api.backend.invoke(method, payload[0]) as Promise<never>,
    on: (event, listener) => api.backend.on(event, (data) => listener(data as never)),
  };
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** An icon-only control: `.icon-btn` with title and aria-label. */
export function iconButton(api: DreyPluginApi, icon: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', 'icon-btn');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(api.ui.icon(icon));
  button.addEventListener('click', onClick);
  return button;
}

export function textButton(api: DreyPluginApi, label: string, classes: readonly string[], icon: string | null, onClick: () => void): HTMLButtonElement {
  const button = el('button');
  button.classList.add(...classes);
  button.type = 'button';
  if (icon !== null) {
    button.append(api.ui.icon(icon));
  }
  button.append(document.createTextNode(label));
  button.addEventListener('click', onClick);
  return button;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
