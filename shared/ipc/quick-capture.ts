import type { ThemeMode, ThemePalette } from '../theme-modes';

/**
 * The contract of the quick capture slip: the small window the system-wide key opens. It has a page, a preload and
 * channels of its own, and reaches nothing of `DreyApi`. The channels are answered on that window's `webContents`
 * only (`electron/quick-capture/`), so no other window can use them.
 */
export const CAPTURE_CHANNELS = {
  load: 'quick-capture:load',
  shown: 'quick-capture:shown',
  keep: 'quick-capture:keep',
  save: 'quick-capture:save',
  close: 'quick-capture:close',
  clip: 'quick-capture:clip',
  clipping: 'quick-capture:clipping',
  removeClipping: 'quick-capture:remove-clipping',
  openNote: 'quick-capture:open-note',
  tags: 'quick-capture:tags',
} as const;

/** The host of the slip's page under `app://`: an origin of its own, apart from the main window's storage. */
export const CAPTURE_HOST = 'quick-capture';

/** The colours of the settings, resolved. */
export interface CaptureLook {
  readonly mode: ThemeMode;
  readonly palette: ThemePalette | null;
  readonly accent: string;
}

/** Every text of the page; the page holds no words of its own. */
export interface CaptureTexts {
  readonly title: string;
  readonly field: string;
  readonly save: string;
  readonly saveKeys: string;
  readonly clip: string;
  readonly clipping: string;
  readonly removeClipping: string;
  readonly openNote: string;
  readonly close: string;
  readonly tags: string;
}

/** One tag the slip can suggest: its name without `#`, how often it is used and its colour. */
export interface CaptureTag {
  readonly tag: string;
  readonly count: number;
  readonly color: string;
}

export interface CaptureState {
  /** What was typed and not saved yet. */
  readonly text: string;
  /** The small picture of the clipping as a `data:` address. */
  readonly clipping: string | null;
  /** Whether this system has a function that takes a clipping; without one there is no button. */
  readonly canClip: boolean;
  /** Why the last save failed. */
  readonly problem: string | null;
  readonly look: CaptureLook;
  readonly texts: CaptureTexts;
}

/** What the slip's preload exposes as `window.captureApi`. */
export interface CaptureApi {
  load(): Promise<CaptureState>;
  /** The slip was opened: the state as main holds it. */
  onShown(listener: (state: CaptureState) => void): void;
  /** Keeps the text as it stands, for the next opening and the next start. */
  keep(text: string): void;
  /** Adds the entry to today's note; null when it is there, else the reason. The slip closes by itself. */
  save(text: string): Promise<string | null>;
  close(): void;
  /** Starts the system's clipping function; answers when it is over, with the reason when it could not start. */
  clip(): Promise<string | null>;
  onClipping(listener: (clipping: string | null) => void): void;
  removeClipping(): void;
  openNote(): void;
  /** The tags of the open workspace, once they are read; none when they cannot be. */
  tags(): Promise<readonly CaptureTag[]>;
}
