import { holdModalFocus } from '@cards/modal-focus';

export interface PluginModalOptions {
  readonly keepOpen?: boolean;
  readonly onClose?: () => void;
}

/** What a plugin's modal needs of the host. */
export interface PluginModalDeps {
  /** Hides the browser pages under it; the answer ends that. */
  readonly holdOverlay: () => () => void;
  /** The plugin's own code threw. */
  readonly failed: (where: 'mount' | 'onClose', error: unknown) => void;
}

/**
 * A centred overlay above everything (`api.ui.showModal`), which holds the keyboard too. A press beside the box closes it unless `keepOpen`; the
 * returned function closes it either way. `onClose` is called once, whichever way it went.
 */
export function openPluginModal(mount: (box: HTMLElement) => void, options: PluginModalOptions, deps: PluginModalDeps): () => void {
  const release = deps.holdOverlay();
  const backdrop = document.createElement('div');
  backdrop.className = 'plugin-modal-backdrop';
  const box = document.createElement('div');
  box.className = 'plugin-modal';
  backdrop.appendChild(box);
  let closed = false;
  let letFocusGo = (): void => undefined;
  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    backdrop.remove();
    letFocusGo();
    release();
    try {
      options.onClose?.();
    } catch (error) {
      deps.failed('onClose', error);
    }
  };
  try {
    mount(box);
  } catch (error) {
    deps.failed('mount', error);
  }
  document.body.appendChild(backdrop);
  letFocusGo = holdModalFocus(box);
  // The box is a child of the backdrop: without the target check a press inside would close the modal before its click.
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop && options.keepOpen !== true) {
      close();
    }
  });
  return close;
}
