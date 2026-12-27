/**
 * Which e2e spec files run apart (milestone 910). The suite runs on several Playwright workers at
 * once: every launch has its own `--user-data-dir`, home, Drey Service and vault, every mock server its worker's
 * port (`worker-port.ts`), and Playwright emulates focus per page, so `document.hasFocus()`, focus and blur work
 * in a window that does not hold the OS focus. What stays machine-wide is the system clipboard, global
 * shortcuts and the window that really holds the keyboard focus: a file that uses one of them is listed here and
 * runs in the `serial` project, one file at a time beside the parallel workers. `e2e-projects.spec.ts` fails on a
 * spec that touches one of the markers below and is not listed, on a listed file that is gone, and on a mock
 * server on a fixed port.
 */

export interface SerialSpec {
  /** The spec file, relative to `e2e/`, forward slashes. */
  readonly file: string;
  /** One line: the machine-wide thing it uses. */
  readonly why: string;
}

export const SERIAL_SPECS: readonly SerialSpec[] = [
  { file: 'assistant-own-tabs.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'assistant-linked-page.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'assistant-reads-page.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'assistant-uses-page.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'browser-certificate.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'browser-pointing.spec.ts', why: 'it gives its window the keyboard focus of the machine, which only one window can have' },
  { file: 'menu-and-dock.spec.ts', why: 'Edit → Copy is checked on the system clipboard, which is machine-wide' },
  { file: 'terminal-find.spec.ts', why: 'it puts a clipboard of its own in the place of the one of the page, which is machine-wide' },
  { file: 'table-cell-edit.spec.ts', why: 'Ctrl+C in a table cell is checked on the system clipboard, which is machine-wide' },
];

/** What a spec uses that one machine has once: the system clipboard, global shortcuts, the OS focus. */
export const MACHINE_WIDE_MARKERS: readonly { readonly pattern: RegExp; readonly what: string }[] = [
  { pattern: /\bclipboard\s*\.\s*(readText|writeText|readHTML|writeHTML|readImage|writeImage|readRTF|writeRTF|read|write|clear)\s*\(/, what: 'the system clipboard' },
  { pattern: /navigator\s*\.\s*clipboard/, what: 'the system clipboard' },
  { pattern: /\bglobalShortcut\b/, what: 'a global shortcut' },
  { pattern: /\.isFocused\s*\(|getFocusedWindow\s*\(|\bwin(dow)?\s*\.\s*focus\s*\(/, what: 'the OS window focus' },
];

/** `[\\/]e2e[\\/]<file>$` for each listed file: Playwright matches a project's files on their absolute path. */
export function serialFilePatterns(): RegExp[] {
  return SERIAL_SPECS.map((spec) => {
    const escaped = spec.file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[\\\\/]');
    return new RegExp(`[\\\\/]e2e[\\\\/]${escaped}$`);
  });
}
