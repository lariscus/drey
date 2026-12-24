/**
 * The strip a conversation target pins above its thread (SDK 1.72, req-364): one element between the
 * panel head and the messages, handed to the active target's `pinned(host)` and taken back (its cleanup
 * called, the element emptied) when the target leaves — another target, the Model, the chat list, the
 * panel closed. The Assistant draws nothing in it; an empty strip is hidden by CSS (`:empty`).
 */
import type { ConversationTarget } from '../../../../shared/plugin-api/renderer';
import { el } from './dom';

export interface TargetPinnedHost {
  readonly node: HTMLElement;
  /** Mounts the given target's strip, or none (null); the same target twice keeps its strip. */
  show(target: ConversationTarget | null): void;
  destroy(): void;
}

export function createTargetPinned(): TargetPinnedHost {
  const node = el('div', 'target-pinned');
  let mounted: string | null = null;
  let cleanup: (() => void) | null = null;
  const unmount = (): void => {
    cleanup?.();
    cleanup = null;
    mounted = null;
    node.textContent = '';
  };
  return {
    node,
    show: (target) => {
      const id = target?.pinned === undefined ? null : target.id;
      if (id === mounted) {
        return;
      }
      unmount();
      if (target !== null && id !== null) {
        mounted = id;
        cleanup = target.pinned!(node);
      }
    },
    destroy: unmount,
  };
}
