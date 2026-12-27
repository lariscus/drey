import { Terminal, type IDisposable } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebglAddon } from '@xterm/addon-webgl';
import type {
  TerminalAppearance,
  TerminalHandle,
  TerminalOptions,
  TerminalSize,
} from '../../../shared/plugin-api/renderer';
import { TERMINAL_HOST_ATTRIBUTE, terminalKeyAction } from '../../../shared/terminal/keys';
import { terminalSearchColours, terminalTheme, type TerminalThemeColours } from '../../../shared/terminal/theme';
import { fileLinkProvider } from './file-link-provider';
import { TerminalClipboard } from './terminal-clipboard';
import { TerminalLinks, type LinkDeps } from './terminal-links';
import { TerminalSearch } from './terminal-search';

/**
 * The lazy half of the terminal seam (req-601b): with its three parts the only code that imports
 * xterm.js, reached through a dynamic `import()` from `TerminalSeamService`,
 * so it is its own chunk and never part of the startup bundle. One call
 * builds one terminal: the WebGL renderer with the DOM renderer as the
 * fallback after a lost context, Unicode 11 widths, links on Ctrl+click
 * (`TerminalLinks`), search (`TerminalSearch`), the clipboard (`TerminalClipboard`), the token theme and the key
 * filter (`shared/terminal/keys.ts`).
 */

/** What the base hands the runtime: the token reader and the link opener. */
export interface XtermDeps extends LinkDeps {
  readonly token: (name: string) => string;
  readonly mode: () => 'dark' | 'light';
  /** Subscribes to a mode or accent change; returns the unsubscribe. */
  readonly onThemeChange: (listener: () => void) => () => void;
}

const DEFAULT_FONT_SIZE = 13;
const DEFAULT_SCROLLBACK = 10_000;
function themeOf(deps: XtermDeps): TerminalThemeColours {
  return terminalTheme(deps.token, deps.mode());
}

/** The appearance options with the base's defaults: `--font-mono`, 13 px, a blinking block, 10 000 lines. */
function appearanceOptions(appearance: TerminalAppearance, deps: XtermDeps): {
  fontFamily: string;
  fontSize: number;
  cursorStyle: 'block' | 'bar' | 'underline';
  cursorBlink: boolean;
  scrollback: number;
} {
  const family = appearance.fontFamily?.trim() ?? '';
  return {
    fontFamily: family !== '' ? family : deps.token('--font-mono').trim() || 'monospace',
    fontSize: appearance.fontSize ?? DEFAULT_FONT_SIZE,
    cursorStyle: appearance.cursorStyle ?? 'block',
    cursorBlink: appearance.cursorBlink ?? true,
    scrollback: appearance.scrollback ?? DEFAULT_SCROLLBACK,
  };
}

function off(disposable: IDisposable): () => void {
  return () => disposable.dispose();
}

export function createXtermTerminal(element: HTMLElement, options: TerminalOptions, deps: XtermDeps): TerminalHandle {
  element.setAttribute(TERMINAL_HOST_ATTRIBUTE, '');
  element.classList.add('drey-terminal');
  const links = new TerminalLinks(deps);
  const term = new Terminal({
    allowProposedApi: true,
    ...appearanceOptions(options, deps),
    lineHeight: 1.2,
    minimumContrastRatio: 4.5,
    drawBoldTextInBrightColors: false,
    theme: themeOf(deps),
    linkHandler: links.marked,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  const search = new TerminalSearch(term, () => terminalSearchColours(deps.token), () => themeOf(deps));
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.loadAddon(links.addresses);
  // After the addresses: where both would take the same text, the address wins.
  const files = options.onFileLink;
  if (files !== undefined) {
    term.registerLinkProvider(fileLinkProvider(term, files));
  }
  term.open(element);
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => webgl.dispose());
    term.loadAddon(webgl);
  } catch {
    // No WebGL here: xterm keeps its DOM renderer.
  }

  const clipboard = new TerminalClipboard(term, element, options);

  term.attachCustomKeyEventHandler((event) => {
    if (event.type === 'keydown' && options.onChord?.(event) === true) {
      event.preventDefault();
      return false;
    }
    const action = terminalKeyAction(event, term.hasSelection());
    if (action === 'program') {
      return true;
    }
    event.preventDefault();
    if (action === 'copy') {
      void clipboard.copy().then(() => term.clearSelection());
    } else if (action === 'paste') {
      void clipboard.paste();
    } else {
      options.onFind?.();
    }
    return false;
  });

  const stopTheme = deps.onThemeChange(() => {
    term.options.theme = themeOf(deps);
    search.recolour();
  });

  const size = (): TerminalSize => ({ cols: term.cols, rows: term.rows });

  return {
    get size() {
      return size();
    },
    write: (data, done) => term.write(data, done),
    onData: (listener) => off(term.onData(listener)),
    onTitleChange: (listener) => off(term.onTitleChange(listener)),
    onResize: (listener) => off(term.onResize(({ cols, rows }) => listener({ cols, rows }))),
    onFocus: (listener) => {
      const textarea = term.textarea;
      textarea?.addEventListener('focus', listener);
      return () => textarea?.removeEventListener('focus', listener);
    },
    fit: () => {
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        fit.fit();
      }
      return size();
    },
    focus: () => term.focus(),
    blur: () => term.blur(),
    hasSelection: () => term.hasSelection(),
    selection: () => term.getSelection(),
    selectAll: () => term.selectAll(),
    copy: () => clipboard.copy(),
    paste: () => clipboard.paste(),
    clear: () => term.clear(),
    searchNext: (text, o) => search.find('next', text, o),
    searchPrevious: (text, o) => search.find('previous', text, o),
    clearSearch: () => search.clear(),
    onSearchResults: (listener) => search.onResults(listener),
    configure: (appearance) => {
      Object.assign(term.options, appearanceOptions(appearance, deps));
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        fit.fit();
      }
    },
    setConpty: (buildNumber) => {
      term.options.windowsPty = { backend: 'conpty', buildNumber };
    },
    setDimmed: (dimmed) => element.classList.toggle('drey-terminal--dimmed', dimmed),
    dispose: () => {
      stopTheme();
      links.hide();
      search.dispose();
      clipboard.dispose();
      term.dispose();
      element.removeAttribute(TERMINAL_HOST_ATTRIBUTE);
      element.classList.remove('drey-terminal', 'drey-terminal--dimmed');
    },
  };
}
