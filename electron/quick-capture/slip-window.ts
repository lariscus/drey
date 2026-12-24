import { BrowserWindow, screen } from 'electron';
import * as path from 'node:path';
import { CAPTURE_HOST } from '../../shared/ipc-api';
import { watchWebContents } from '../logger';
import { attachContextMenu } from '../menu';

/** The slip at 100 % zoom, in CSS pixels. */
const SIZE = { width: 520, height: 320 };

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where the slip stands on a screen: in the middle, a little above it, and never larger than the screen. */
export function slipBounds(area: Rect, zoom: number): Rect {
  const width = Math.min(Math.round(SIZE.width * zoom), area.width);
  const height = Math.min(Math.round(SIZE.height * zoom), area.height);
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 3), width, height };
}

export interface SlipWindowDeps {
  /** Registers the answers on the window's own `ipc`, before its page loads. */
  readonly onCreated: (webContents: Electron.WebContents) => void;
  /** Closed by the system (Alt+F4) instead of by the page. */
  readonly onClose: () => void;
  readonly zoom: () => number;
  readonly background: () => string;
}

/**
 * The slip's window. Sandboxed and without Node like the main one (ADR-0001), with a page, a preload and an origin of
 * its own; it navigates nowhere and opens nothing. It is made once and then only shown and hidden, so it is there at
 * the press of the key. It has no parent: the main window stays where it is.
 */
export class SlipWindow {
  private window: BrowserWindow | null = null;
  private away = false;

  constructor(private readonly deps: SlipWindowDeps) {}

  /** On screen, also while a clipping is taken. */
  get open(): boolean {
    return this.window !== null && this.window.isVisible();
  }

  get focused(): boolean {
    return this.window !== null && this.window.isFocused();
  }

  send(channel: string, payload: unknown): void {
    this.window?.webContents.send(channel, payload);
  }

  /** Shows it where the pointer is, with the keyboard focus in it. */
  show(): void {
    const existed = this.window !== null;
    const window = this.window ?? this.prepare();
    const place = (): void => {
      const bounds = slipBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, this.deps.zoom());
      window.setBackgroundColor(this.deps.background());
      window.webContents.setZoomFactor(this.deps.zoom());
      // Twice: the first move may change the scale of the screen, and with it the size.
      window.setBounds(bounds);
      window.setBounds(bounds);
      toFront(window);
    };
    if (existed && !window.webContents.isLoading()) {
      place();
    } else {
      window.once('ready-to-show', place);
    }
  }

  /** Gives it the focus where it stands. */
  front(): void {
    if (this.window !== null) {
      this.back();
      toFront(this.window);
    }
  }

  /** Hides it. `giveBack`: the program that was in front before gets the keyboard focus. */
  hide(giveBack: boolean): void {
    const window = this.window;
    if (window === null || !window.isVisible()) {
      return;
    }
    // Windows gives the focus of a hidden window to another one of the same program; `blur` gives it to the next
    // window on the screen, which is the one the slip was opened over.
    if (giveBack && window.isFocused()) {
      window.blur();
    }
    window.hide();
    this.reappear(window);
  }

  /** Out of the way of a clipping: not to be seen or clicked, but still the window that gets the focus back. */
  vanish(): void {
    this.away = true;
    this.window?.setIgnoreMouseEvents(true);
    this.window?.setOpacity(0);
  }

  /** Ends {@link vanish}; nothing when it was hidden meanwhile. */
  back(): void {
    if (this.window !== null && this.away) {
      this.reappear(this.window);
      toFront(this.window);
    }
  }

  dispose(): void {
    this.window?.destroy();
    this.window = null;
  }

  private reappear(window: BrowserWindow): void {
    if (this.away) {
      this.away = false;
      window.setIgnoreMouseEvents(false);
      window.setOpacity(1);
    }
  }

  /** Makes the window, hidden. */
  prepare(): BrowserWindow {
    const window = new BrowserWindow({
      ...SIZE,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      backgroundColor: this.deps.background(),
      webPreferences: {
        preload: path.join(__dirname, 'capture-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });
    this.window = window;
    attachContextMenu(window);
    watchWebContents(window.webContents);
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.on('close', (event) => {
      event.preventDefault();
      this.deps.onClose();
    });
    window.webContents.on('render-process-gone', () => this.dispose());
    this.deps.onCreated(window.webContents);
    window.loadURL(`app://${CAPTURE_HOST}/index.html`).catch((error: unknown) => console.warn(`Quick capture: ${String(error)}`));
    return window;
  }
}

/** In front of every window, also where the system does not hand out the focus. */
function toFront(window: BrowserWindow): void {
  window.setAlwaysOnTop(true);
  window.show();
  window.focus();
  window.webContents.focus();
  window.setAlwaysOnTop(false);
}
