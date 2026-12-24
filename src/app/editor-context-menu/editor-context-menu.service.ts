import { Injectable, signal } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { EditorContextMenuRegistry } from '../plugin-host';
import type { EditorContextMenuTarget } from '../../../shared/plugin-api/renderer';
import { clickedTextPos } from './menu-position';

/** Where the editor's right-click menu is anchored, or `null` when closed. */
export interface EditorMenuAnchor {
  x: number;
  y: number;
}

/**
 * Builds the click target for the editor context menu: an
 * image-tab surface when the click landed on `[data-drey-image]`, an
 * editor surface when it landed inside `.cm-editor`. Exported (with the
 * view lookup injected) so the spec can drive it without real DOM
 * geometry; `findView` is `EditorView.findFromDOM` at the call site.
 *
 * Returns `null` when the DOM does not map to either surface — the native
 * menu path stays untouched then.
 */
export function buildMenuTarget(
  target: Element,
  findView: (cmHost: HTMLElement) => EditorView | null,
): EditorContextMenuTarget | null {
  const imageHost = target.closest('[data-drey-image]');
  if (imageHost !== null) {
    const imagePath = imageHost.getAttribute('data-drey-image');
    const vaultId = imageHost.getAttribute('data-drey-image-vault');
    return imagePath
      ? { surface: 'image', imagePath, ...(vaultId ? { vaultId } : {}) }
      : null;
  }
  const cmHost = target.closest('.cm-editor');
  if (cmHost === null) {
    return null;
  }
  // Only a pane editor carries `data-drey-doc`; the entry drawer's and the
  // plugin composers' surfaces stay docPath-less so document-scoped menu
  // rows do not fire on capture/composer surfaces.
  const docPath = target.closest('app-editor')?.getAttribute('data-drey-doc') ?? null;
  let line: { number: number; text: string } | null = null;
  try {
    const view = findView(cmHost as HTMLElement);
    line = view === null ? null : view.state.doc.lineAt(view.posAtDOM(target));
  } catch {
    line = null; // `posAtDOM` rejects nodes outside the document (scroll gadgets etc.)
  }
  return {
    surface: 'editor',
    docPath,
    target,
    lineNumber: line === null ? null : line.number,
    lineText: line === null ? null : line.text,
  };
}

/**
 * Owns the editor's renderer context menu. A single
 * capture-phase `contextmenu` listener on `window` (same shape as
 * `DropGuardService`): when the click is inside a CodeMirror surface or on
 * an image tab it cancels the default and opens the in-app menu; anywhere
 * else -- native `<input>`/`<textarea>` in Settings, the entry topic field,
 * the rendered Markdown -- it does nothing and Electron's own
 * `context-menu` handler (`electron/menu.ts`, gated on `formControlType`)
 * shows the OS menu.
 *
 * Besides the clamped anchor it records WHAT was clicked
 * (`EditorContextMenuTarget`) so plugin-contributed rows can be
 * surface-scoped (the ocr plugin's "Recognize text").
 *
 * Force-instantiated from `App` via `start()`.
 */
@Injectable({ providedIn: 'root' })
export class EditorContextMenuService {
  /** Viewport-clamped anchor while the menu is open. */
  readonly anchor = signal<EditorMenuAnchor | null>(null);
  /** What the open menu was opened on; null while closed. */
  readonly menuTarget = signal<EditorContextMenuTarget | null>(null);
  /** The click's own viewport point (the anchor is clamped). */
  readonly point = signal<EditorMenuAnchor | null>(null);
  /**
   * The clicked CodeMirror view and the text position the click landed on (req-468), both taken
   * at the event: the right-click's mousedown may move the caret into a rendered table, which then
   * shows its source and drops the clicked cell from the DOM before the menu renders.
   */
  private readonly clickedView = signal<EditorView | null>(null);
  readonly textPos = signal<number | null>(null);

  constructor(private readonly registry: EditorContextMenuRegistry) {}

  start(): void {
    if (typeof window === 'undefined') {
      return;
    }
    window.addEventListener('contextmenu', this.onContextMenu, { capture: true });
  }

  close(): void {
    this.anchor.set(null);
    this.menuTarget.set(null);
    this.point.set(null);
    this.clickedView.set(null);
    this.textPos.set(null);
  }

  /**
   * The CodeMirror view of the surface the open menu sits on, or `null`
   * (menu closed, image target, view already gone). The clipboard rows
   * dispatch against THIS view -- not `EditTargetService`'s last-focused
   * pane editor -- so a right-click on a plugin composer (which never
   * registers with the edit target) cuts/copies/pastes right there.
   */
  resolveView(): EditorView | null {
    const target = this.menuTarget();
    return target === null || target.surface !== 'editor' ? null : this.clickedView();
  }

  private readonly onContextMenu = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const menuTarget = buildMenuTarget(target, (el) => EditorView.findFromDOM(el));
    if (menuTarget === null) {
      return;
    }
    // Open only when the menu would have at least one row: an image tab has
    // no built-in rows, so without plugin items there is nothing to show —
    // the native (here: no-op) behaviour stays. Plugin rows count even when
    // disabled (grayed out — that is information worth a menu).
    if (
      menuTarget.surface === 'image' &&
      this.registry.items(menuTarget).filter((item) => item.run !== undefined).length === 0
    ) {
      return;
    }
    event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    const host = menuTarget.surface === 'editor' ? target.closest('.cm-editor') : null;
    const view = host === null ? null : EditorView.findFromDOM(host as HTMLElement);
    this.clickedView.set(view);
    this.textPos.set(view === null ? null : clickedTextPos(view, target, point));
    this.menuTarget.set(menuTarget);
    this.point.set(point);
    // req-440: the clamps keep the 300 px menu (the css caps its height at
    // 460 px, scrollable beyond) on screen; Format › flips to the menu's
    // left side when the right has no room for it.
    this.anchor.set({
      x: Math.max(0, Math.min(event.clientX, window.innerWidth - 300)),
      y: Math.max(0, Math.min(event.clientY, window.innerHeight - 460)),
    });
  };
}
