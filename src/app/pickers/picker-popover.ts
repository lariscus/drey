/**
 * The popover every drawn picker sits in (req-471): one open at a time,
 * placed at an anchor inside the viewport, closed by Escape or a press
 * outside, focus handed back to where it was. The picker decides what a
 * dismissal means (cancel for the date picker, commit for the colour
 * picker) through `onDismiss`.
 */
import type { PickerAnchor } from '../../../shared/plugin-api/renderer';

/** How a popover was dismissed: Escape, or a press outside it. */
export type DismissReason = 'escape' | 'outside';

/** The gap between the anchor and the popover, and the viewport margin. */
const GAP = 6;
const MARGIN = 8;

let current: { readonly close: () => void } | null = null;

/** Closes the open picker popover, if any, without a dismissal callback. */
export function closeOpenPicker(): void {
  current?.close();
}

/**
 * Mounts `root` as the one open picker popover. Returns its close
 * function; `onDismiss` runs (before the close) on Escape or an outside press.
 */
export function openPickerPopover(root: HTMLElement, anchor: PickerAnchor, onDismiss: (reason: DismissReason) => void, holdOverlay: () => () => void): () => void {
  closeOpenPicker();
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const release = holdOverlay();
  let closed = false;
  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    document.removeEventListener('mousedown', onDown, true);
    root.remove();
    release();
    if (current?.close === close) {
      current = null;
    }
    if (root.contains(document.activeElement) || document.activeElement === document.body) {
      opener?.focus();
    }
  };
  const onDown = (event: MouseEvent): void => {
    if (!root.contains(event.target as Node)) {
      onDismiss('outside');
      close();
    }
  };
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onDismiss('escape');
      close();
    }
  });
  root.classList.add('picker-pop');
  root.style.position = 'fixed';
  root.style.left = `${anchor.left}px`;
  root.style.top = `${anchor.top + GAP}px`;
  document.body.appendChild(root);
  placeInViewport(root, anchor);
  document.addEventListener('mousedown', onDown, true);
  current = { close };
  return close;
}

/** Keeps the popover inside the window: shifted left, or flipped above the anchor. */
function placeInViewport(root: HTMLElement, anchor: PickerAnchor): void {
  const width = root.offsetWidth;
  const height = root.offsetHeight;
  const left = Math.max(MARGIN, Math.min(anchor.left, window.innerWidth - width - MARGIN));
  let top = anchor.top + GAP;
  if (top + height > window.innerHeight - MARGIN) {
    const above = (anchor.above ?? anchor.top) - GAP - height;
    top = above >= MARGIN ? above : Math.max(MARGIN, window.innerHeight - height - MARGIN);
  }
  root.style.left = `${left}px`;
  root.style.top = `${top}px`;
}

/** `document.createElement` with a class and text in one call. */
export function pickerEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}
