import type { Terminal } from '@xterm/xterm';
import type { TerminalOptions } from '../../../shared/plugin-api/renderer';
import { clipboardWrite } from '../../../shared/terminal/osc';

/**
 * The one door between a terminal and the clipboard. Every paste goes through `onPaste` first, whichever way it came
 * (a chord, the menu, Shift+Insert), and a program's own write (OSC 52) through `onClipboardWrite`. A program that
 * asks what is on the clipboard gets no answer.
 */
export class TerminalClipboard {
  /** A paste is being asked about: a second one does not start beside it. */
  private asking = false;
  private disposed = false;

  constructor(
    private readonly term: Terminal,
    private readonly element: HTMLElement,
    private readonly options: Pick<TerminalOptions, 'onPaste' | 'onClipboardWrite'>,
  ) {
    element.addEventListener('paste', this.onPasteEvent, true);
    term.parser.registerOscHandler(52, (data) => {
      const text = clipboardWrite(data);
      if (text !== null) {
        void this.programWrites(text);
      }
      return true;
    });
  }

  async copy(): Promise<boolean> {
    const text = this.term.getSelection();
    if (text === '') {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  }

  async paste(): Promise<void> {
    await this.give(await navigator.clipboard.readText());
  }

  dispose(): void {
    this.disposed = true;
    this.element.removeEventListener('paste', this.onPasteEvent, true);
  }

  /** The browser's own paste, taken before xterm.js hears it. */
  private readonly onPasteEvent = (event: ClipboardEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    void this.give(event.clipboardData?.getData('text/plain') ?? '');
  };

  private async give(text: string): Promise<void> {
    if (text === '' || this.asking || this.disposed) {
      return;
    }
    this.asking = true;
    try {
      const allowed = (await this.options.onPaste?.({ text, bracketed: this.term.modes.bracketedPasteMode })) ?? true;
      if (allowed && !this.disposed) {
        this.term.paste(text);
      }
    } catch (error) {
      console.error('[terminal] nothing was pasted', error);
    } finally {
      this.asking = false;
    }
  }

  private async programWrites(text: string): Promise<void> {
    try {
      if ((await this.options.onClipboardWrite?.(text)) === true) {
        await navigator.clipboard.writeText(text);
      }
    } catch (error) {
      console.warn('[terminal] a program could not write to the clipboard', error);
    }
  }
}
