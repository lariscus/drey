import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el } from './dom.js';

/** The box every assistant picker is built in: a head line above a body. */
export interface PickerFrame {
  readonly box: HTMLElement;
  readonly headLabel: HTMLElement;
  readonly bodyArea: HTMLElement;
}

export function pickerFrame(title: string): PickerFrame {
  const box = el('div', 'assistant-picker');
  const headLabel = el('div', 'assistant-picker-head', title);
  const bodyArea = el('div', 'assistant-picker-body');
  box.append(headLabel, bodyArea);
  return { box, headLabel, bodyArea };
}

/**
 * Shows the picker as a modal (`api.ui.showModal`; same gesture as the
 * templates picker). Returns the function that closes it.
 */
export function showPicker(api: Pick<DreyPluginApi, 'ui'>, box: HTMLElement, onMounted?: () => void): () => void {
  return api.ui.showModal((mount) => {
    mount.classList.add('assistant-picker-host');
    mount.appendChild(box);
    onMounted?.();
  });
}

/** Which edge of its control an anchored picker lines up with: `end` (the model button, at the composer's right) or `start` (the attach button, at its left). */
export type AnchorEdge = 'start' | 'end';

/** Where an anchored picker stands: the edge it lines up with, and what it opens above (the control itself unless named — the attach menu opens above the whole composer, req-875). */
export interface AnchorPlacement {
  readonly edge?: AnchorEdge;
  readonly above?: HTMLElement;
  /** Told once, however the picker closes. */
  readonly closed?: (() => void) | undefined;
  /** `api.ui.holdOverlay`: the picker lies above a browser page. */
  readonly holdOverlay: DreyPluginApi['ui']['holdOverlay'];
}

/**
 * Shows a picker as a menu right above the control that opened it (the composer's model button, owner
 * 2026-12-12): its right edge on the control's (`end`) or its left edge (`start`, req-875), opening upward,
 * (or above `placement.above`) on the one menu surface, kept inside the window. A click outside, a resize or the picker's own close ends
 * it; focus returns to the control. Returns the function that closes it.
 */
export function showAnchoredPicker(box: HTMLElement, anchor: HTMLElement, onMounted: (() => void) | undefined, placement: AnchorPlacement): () => void {
  const edge = placement.edge ?? 'end';
  const backdrop = el('div', 'assistant-menu-backdrop');
  box.classList.add('assistant-anchored');
  const bounds = anchor.getBoundingClientRect();
  if (edge === 'start') {
    box.style.left = `${Math.max(0, bounds.left)}px`;
  } else {
    box.style.right = `${Math.max(0, window.innerWidth - bounds.right)}px`;
  }
  const top = (placement.above ?? anchor).getBoundingClientRect().top;
  box.style.bottom = `calc(${Math.max(0, window.innerHeight - top)}px + var(--space-1))`;
  box.style.maxHeight = `calc(${Math.max(0, top)}px - var(--space-2))`;
  let open = true;
  const close = (): void => {
    if (!open) {
      return;
    }
    open = false;
    window.removeEventListener('resize', close);
    backdrop.remove();
    box.remove();
    anchor.focus();
    placement.closed?.();
  };
  backdrop.addEventListener('pointerdown', close);
  window.addEventListener('resize', close);
  document.body.append(backdrop, box);
  placement.holdOverlay(box);
  if (edge === 'start') {
    const width = box.getBoundingClientRect().width;
    if (bounds.left + width > window.innerWidth) {
      box.style.left = `${Math.max(0, window.innerWidth - width)}px`;
    }
  }
  onMounted?.();
  return close;
}
