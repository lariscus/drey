/**
 * The terminal plugin's device config keys (req-601c), read by main and the
 * renderer alike: `<userData>/plugins/terminal/config.json`, never a vault
 * or the workspace definition (ADR-0122).
 */
export const TERMINAL_SETTINGS = {
  /** Profile ids not offered in the picker. */
  hiddenProfiles: 'hiddenProfiles',
  /** The profile *New terminal* starts; absent = PowerShell 7, else Windows PowerShell. */
  defaultProfile: 'defaultProfile',
  /** Read the owner's custom profiles from Windows Terminal's `settings.json` (default on). */
  includeWindowsTerminal: 'includeWindowsTerminal',
  /** The own profiles of Settings → Terminal. */
  ownProfiles: 'ownProfiles',
  /** Ask before a tab, a pane or Drey closes while a program runs (default on). */
  confirmClose: 'confirmClose',
  /** Ask before a paste whose lines would run as they arrive (default on). */
  confirmPaste: 'confirmPaste',
  /** Whether a program may write to the clipboard: `ask` once per shell (default), `allow`, `never`. */
  programClipboard: 'programClipboard',
  /** Bring tabs, panes and folders back on the next start (default on). */
  reopenOnStart: 'reopenOnStart',
  /** The saved layout itself. */
  session: 'session',
  /** Appearance: empty font = the app's code font. */
  fontFamily: 'fontFamily',
  fontSize: 'fontSize',
  cursorStyle: 'cursorStyle',
  cursorBlink: 'cursorBlink',
  scrollback: 'scrollback',
} as const;
