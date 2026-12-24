import { formatChord } from './command';

/**
 * A shortcut the registry knows but does not run: CodeMirror's own
 * keymap, the menu-standard editing chords and the editor's typing
 * triggers. None can be changed. `chords` are in the
 * `shared/keybindings.ts` grammar and print per platform; `typed` is a
 * key sequence typed into the editor, printed as it is.
 */
export interface FixedShortcut {
  readonly label: string;
  readonly chords?: readonly string[];
  readonly typed?: string;
}

/**
 * The fixed rows, owned by the keybinding module beside the commands so
 * the Help page and Settings → Keyboard shortcuts read one list
 * (`KeybindingService.fixed()`, req-484).
 */
export const FIXED_SHORTCUTS: readonly FixedShortcut[] = [
  { label: 'Undo', chords: ['Mod+Z'] },
  { label: 'Redo', chords: ['Mod+Shift+Z'] },
  { label: 'Cut', chords: ['Mod+X'] },
  { label: 'Copy', chords: ['Mod+C'] },
  { label: 'Paste', chords: ['Mod+V'] },
  { label: 'Select all', chords: ['Mod+A'] },
  { label: 'Find in note', chords: ['Mod+F'] },
  { label: 'Select line', chords: ['Mod+L'] },
  { label: 'Move line up / down', chords: ['Alt+ArrowUp', 'Alt+ArrowDown'] },
  { label: 'Toggle task done (on a task line)', chords: ['Mod+Enter'] },
  { label: 'Open the completion list', chords: ['Mod+Space'] },
  { label: 'Close a menu, dialog or the palette', chords: ['Escape'] },
  { label: 'Open the block menu (at the start of an empty line)', typed: '/' },
  { label: 'Autocomplete a note name (wikilink)', typed: '[[' },
  { label: 'Autocomplete a tag', typed: '#' },
];

/** A fixed row's keys as the menus print them: `Alt Up / Alt Down`, `[[`. */
export function formatFixedShortcut(row: FixedShortcut): string {
  if (row.typed !== undefined) {
    return row.typed;
  }
  return (row.chords ?? []).map((chord) => formatChord(chord)).join(' / ');
}
