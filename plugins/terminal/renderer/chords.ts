import type { FocusDirection, SplitDirection } from './pane-tree';

/**
 * The Terminal panel's own chords (req-601b), the
 * Windows Terminal set: `Alt+Shift+=` / `Alt+Shift+-` split, `Alt+arrow`
 * moves focus, `Ctrl+Shift+W` closes the pane, `Ctrl+Tab` /
 * `Ctrl+PageDown` and back cycle the tabs, `Ctrl+Shift+`` ` opens a new
 * terminal (with `Alt` the profile menu). Matched by the physical key
 * (`code`), so a German layout's `´` / `ß` keys behave as on a US one.
 */
export type PanelChord =
  | { readonly kind: 'split'; readonly direction: SplitDirection }
  | { readonly kind: 'focus'; readonly direction: FocusDirection }
  | { readonly kind: 'close-pane' }
  | { readonly kind: 'cycle'; readonly offset: 1 | -1 }
  | { readonly kind: 'new'; readonly withProfile: boolean };

export interface ChordKey {
  readonly type: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

const ARROWS: Readonly<Record<string, FocusDirection>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

export function panelChord(event: ChordKey): PanelChord | null {
  if (event.type !== 'keydown' || event.metaKey) {
    return null;
  }
  const { ctrlKey: ctrl, shiftKey: shift, altKey: alt, code } = event;
  if (alt && shift && !ctrl) {
    if (code === 'Equal' || code === 'NumpadAdd') {
      return { kind: 'split', direction: 'right' };
    }
    if (code === 'Minus' || code === 'NumpadSubtract') {
      return { kind: 'split', direction: 'down' };
    }
  }
  if (alt && !shift && !ctrl && ARROWS[code] !== undefined) {
    return { kind: 'focus', direction: ARROWS[code] };
  }
  if (ctrl && code === 'Backquote' && shift) {
    return { kind: 'new', withProfile: alt };
  }
  if (!ctrl || alt) {
    return null;
  }
  if (shift && code === 'KeyW') {
    return { kind: 'close-pane' };
  }
  if (code === 'Tab') {
    return { kind: 'cycle', offset: shift ? -1 : 1 };
  }
  if (!shift && (code === 'PageDown' || code === 'PageUp')) {
    return { kind: 'cycle', offset: code === 'PageDown' ? 1 : -1 };
  }
  return null;
}
