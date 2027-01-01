import { app, clipboard, nativeImage, nativeTheme, shell } from 'electron';
import * as path from 'node:path';
import type { AppConfig } from '../../shared/app-config';
import { i18n } from '../../shared/i18n';
import { CAPTURE_CHANNELS, type CaptureState, type CaptureTag, type CaptureTexts } from '../../shared/ipc-api';
import { appearanceLook } from '../../shared/theme-look';
import { accentSurfaces } from '../../shared/theme-modes';
import { Clipping, CLIPPING_ADDRESS } from './clipping';
import type { DayEntryWriter } from './day-entry';
import { KeptSlip } from './kept-slip';
import { SlipWindow } from './slip-window';

export { DayEntryWriter, NoAnswerError } from './day-entry';
export { slipTags } from './slip-tags';

export interface QuickCaptureDeps {
  /** The one way into the day's note, shared with the topic page. */
  readonly entries: DayEntryWriter;
  readonly config: () => Pick<AppConfig, 'appearance'>;
  /** Opens the day's note in the main window. */
  readonly openNote: () => void;
  /** What the slip can suggest after a `#`; never rejects. */
  readonly tags: () => Promise<readonly CaptureTag[]>;
}

const PNG = 'image/png';
/** The small picture is drawn at most this large, twice its place on the slip. */
const SMALL = { width: 224, height: 152 };

/**
 * Quick capture: the system-wide key opens a slip over the program in front, and what is written on it lands in the
 * day's note with the time. This holds what stands on the slip and answers its page; the window is `SlipWindow`, the
 * way into the note `DayEntryWriter`. The text is given up only once the note has it.
 */
export class QuickCapture {
  private readonly kept = new KeptSlip(path.join(app.getPath('userData'), 'quick-capture'));
  private readonly slip: SlipWindow;
  private readonly canClip = process.platform === 'win32' && app.getApplicationNameForProtocol(CLIPPING_ADDRESS) !== '';
  private clipping: Clipping | null = null;
  private saving: Promise<string | null> | null = null;
  private problem: string | null = null;

  constructor(private readonly deps: QuickCaptureDeps) {
    this.slip = new SlipWindow({
      onCreated: (webContents) => this.answer(webContents.ipc),
      onClose: () => this.close(),
      zoom: () => deps.config().appearance.zoom,
      background: () => {
        const { mode, palette } = this.look();
        return accentSurfaces(mode, palette).content;
      },
    });
  }

  /** The key was pressed. */
  open(): void {
    this.clipping?.stop();
    if (this.slip.open) {
      this.slip.front();
      return;
    }
    this.slip.send(CAPTURE_CHANNELS.shown, this.state());
    this.slip.show();
  }

  /** Writes at once what still waits. Only for the end of the process. */
  finishWrites(): void {
    this.kept.finishWrites();
  }

  /** The main window is gone: the slip must not keep Drey running. */
  dispose(): void {
    this.clipping?.stop();
    this.slip.dispose();
    this.finishWrites();
  }

  /** The page's channels, on the slip's own `ipc`: no other window can use them. */
  private answer(ipc: Electron.WebContents['ipc']): void {
    ipc.handle(CAPTURE_CHANNELS.load, () => this.state());
    ipc.handle(CAPTURE_CHANNELS.tags, () => this.deps.tags());
    ipc.on(CAPTURE_CHANNELS.keep, (_event, text: unknown) => {
      if (typeof text === 'string' && this.saving === null) {
        this.problem = null;
        this.kept.setText(text);
      }
    });
    ipc.handle(CAPTURE_CHANNELS.save, (_event, text: unknown) => {
      this.saving ??= this.save(String(text)).finally(() => (this.saving = null));
      return this.saving;
    });
    ipc.on(CAPTURE_CHANNELS.close, () => this.close());
    ipc.handle(CAPTURE_CHANNELS.clip, () => this.clip());
    ipc.on(CAPTURE_CHANNELS.removeClipping, () => this.setClipping(null));
    ipc.on(CAPTURE_CHANNELS.openNote, () => {
      this.clipping?.stop();
      this.slip.hide(false);
      this.deps.openNote();
    });
  }

  private close(): void {
    this.clipping?.stop();
    this.slip.hide(true);
  }

  private async save(text: string): Promise<string | null> {
    this.kept.setText(text);
    this.problem = null;
    if (text.trim() === '' && this.kept.clipping === null) {
      return null;
    }
    try {
      await this.deps.entries.add({ text, clipping: this.kept.clipping });
      this.kept.clear();
      this.close();
    } catch (error) {
      this.problem = i18n.t('capture.not_saved', { reason: error instanceof Error ? error.message : String(error) });
    }
    return this.problem;
  }

  private async clip(): Promise<string | null> {
    if (this.clipping !== null || this.saving !== null || !this.canClip) {
      return null;
    }
    const clipping = new Clipping({
      open: () => shell.openExternal(CLIPPING_ADDRESS),
      picture: clipboardPicture,
      focused: () => this.slip.focused,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    this.clipping = clipping;
    this.slip.vanish();
    try {
      const picture = await clipping.take(() => this.slip.back());
      if (picture !== null) {
        this.setClipping(picture);
      }
      return null;
    } catch {
      return i18n.t('capture.clip_failed');
    } finally {
      this.clipping = null;
      this.slip.back();
    }
  }

  private setClipping(picture: Buffer | null): void {
    if (this.saving === null) {
      this.kept.setClipping(picture);
      this.slip.send(CAPTURE_CHANNELS.clipping, this.small());
    }
  }

  private small(): string | null {
    if (this.kept.clipping === null) {
      return null;
    }
    const picture = nativeImage.createFromBuffer(this.kept.clipping);
    const { width, height } = picture.getSize();
    const scale = Math.min(1, SMALL.width / width, SMALL.height / height);
    return (scale < 1 ? picture.resize({ width: Math.max(1, Math.round(width * scale)), quality: 'best' }) : picture).toDataURL();
  }

  private look(): ReturnType<typeof appearanceLook> {
    return appearanceLook(this.deps.config().appearance, nativeTheme.shouldUseDarkColors);
  }

  private state(): CaptureState {
    return {
      text: this.kept.text,
      clipping: this.small(),
      canClip: this.canClip,
      problem: this.problem,
      look: this.look(),
      texts: texts(),
    };
  }
}

/** The clipboard's picture as PNG; null without one. Rejects while another program holds the clipboard. */
async function clipboardPicture(): Promise<Buffer | null> {
  if (!(await clipboard.has(PNG))) {
    return null;
  }
  const item = (await clipboard.read()).find(({ types }) => types.includes(PNG));
  return item === undefined ? null : Buffer.from(await ((await item.getType(PNG)) as Blob).arrayBuffer());
}

function texts(): CaptureTexts {
  return {
    title: i18n.t('capture.title'),
    field: i18n.t('capture.field'),
    save: i18n.t('capture.save'),
    saveKeys: i18n.t('capture.save_keys'),
    clip: i18n.t('capture.clip'),
    clipping: i18n.t('capture.clipping'),
    removeClipping: i18n.t('capture.remove_clipping'),
    openNote: i18n.t('capture.open_note'),
    close: i18n.t('capture.close'),
    tags: i18n.t('capture.tags'),
  };
}
