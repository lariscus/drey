/**
 * `src/app/keybindings` — the app-wide keyboard-command registry: a
 * `Command` shape and the `KeybindingService` that maps chord strings onto
 * commands via one capture-phase listener, through the user's overrides.
 *
 * This barrel is the module's only public surface — import from
 * `../keybindings`, never a file inside it (enforced by `eslint.config.mjs`).
 */

export type { Command } from './command';
export { formatChord } from './command';
export type { FixedShortcut } from './fixed-shortcuts';
export { formatFixedShortcut } from './fixed-shortcuts';
export { SELECT_ALL_SCOPE_ATTR, selectAllInFocus } from './select-all-scope';
export { KeybindingService } from './keybinding.service';
