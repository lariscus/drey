/**
 * The recognizer as the main process sees it: started with the first run, kept for a while between two, and gone when
 * nobody spoke for five minutes. One run at a time; a new one ends the one before, whose last words still come.
 */
import type { ListeningLanguage } from '../../shared/listening';
import type { RecognizerProcess } from './recognizer-process';
import type { RecognizerNotice } from './recognizer-words';

export interface RunListener {
  ready(): void;
  /** `heard`: the seconds of sound that are worked through. */
  words(text: string, heard: number): void;
  finished(text: string): void;
  /** `begun`: it had started before. */
  failed(begun: boolean): void;
}

interface Living {
  readonly process: RecognizerProcess;
  loaded: boolean;
  readonly gone: Promise<void>;
}

const KEPT_MS = 5 * 60_000;
/** Long enough for a slow disk and a virus scanner that reads the model first. */
const LOAD_MS = 90_000;
/** A finished run that gives no sign for so long is stuck: its last words do not come any more. */
const CLOSING_MS = 10_000;

export class Recognizer {
  private living: Living | null = null;
  private readonly runs = new Map<number, RunListener>();
  private last = 0;
  private idle: NodeJS.Timeout | null = null;
  /** The finished runs whose last words are still to come, and the end of the wait for them. */
  private readonly closing = new Set<number>();
  private stuck: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(
    private readonly start: () => RecognizerProcess,
    private readonly keptMs = KEPT_MS,
    private readonly loadMs = LOAD_MS,
    private readonly closingMs = CLOSING_MS,
  ) {}

  /** Begins a run and answers its number; sound may come at once. */
  begin(folder: string, language: ListeningLanguage, listener: RunListener): number {
    const run = ++this.last;
    if (this.closed) {
      listener.failed(true);
      return run;
    }
    this.runs.forEach((_listener, before) => this.closing.add(before));
    this.runs.set(run, listener);
    const living = (this.living ??= this.load(folder));
    living.process.post({ type: 'begin', run, language });
    if (living.loaded) {
      listener.ready();
      this.wait();
    }
    this.used();
    return run;
  }

  hear(run: number, samples: Float32Array): void {
    if (this.runs.has(run)) {
      this.living?.process.post({ type: 'hear', run, samples });
      this.used();
    }
  }

  finish(run: number): void {
    if (this.runs.has(run)) {
      this.living?.process.post({ type: 'finish', run });
      this.closing.add(run);
      this.wait();
    }
  }

  /** Whether the program starts with the model in `folder`. */
  async starts(folder: string): Promise<boolean> {
    await this.end();
    return new Promise((resolve) => {
      const run = this.begin(folder, 'auto', { ready: () => (this.finish(run), resolve(true)), words: () => undefined, finished: () => undefined, failed: () => resolve(false) });
    });
  }

  /** Ends the program for good: no run starts another one. */
  close(): Promise<void> {
    this.closed = true;
    return this.end();
  }

  /** Ends the program; resolves when it is gone. */
  async end(): Promise<void> {
    const { living } = this;
    if (living !== null) {
      this.lost(living);
      living.process.kill();
      await living.gone;
    }
  }

  private load(folder: string): Living {
    const process = this.start();
    const slow = setTimeout(() => process.kill(), this.loadMs);
    const gone = new Promise<void>((resolve) =>
      process.onExit(() => {
        clearTimeout(slow);
        this.lost(living);
        resolve();
      }),
    );
    const living: Living = { process, loaded: false, gone };
    process.onNotice((notice) => {
      if (notice.type === 'loaded') {
        clearTimeout(slow);
        living.loaded = true;
        this.runs.forEach((listener) => listener.ready());
        this.wait();
      } else {
        this.tell(notice);
      }
    });
    process.post({ type: 'load', folder });
    return living;
  }

  private tell(notice: Exclude<RecognizerNotice, { readonly type: 'loaded' }>): void {
    const listener = this.runs.get(notice.run);
    if (notice.type === 'words') {
      listener?.words(notice.text, notice.heard);
    } else {
      this.runs.delete(notice.run);
      this.closing.delete(notice.run);
      listener?.finished(notice.text);
    }
    this.wait();
  }

  /** Begins anew with every sign of life: a slow computer still has sound to work through. */
  private wait(): void {
    clearTimeout(this.stuck ?? undefined);
    this.stuck = this.closing.size > 0 && this.living?.loaded === true ? setTimeout(() => void this.end(), this.closingMs) : null;
  }

  private lost(living: Living): void {
    if (this.living === living) {
      this.living = null;
      this.closing.clear();
      this.wait();
      const open = [...this.runs.values()];
      this.runs.clear();
      open.forEach((listener) => listener.failed(living.loaded));
    }
  }

  private used(): void {
    if (this.idle === null) {
      this.idle = setTimeout(() => {
        this.idle = null;
        void this.end();
      }, this.keptMs);
      this.idle.unref();
    } else {
      this.idle.refresh();
    }
  }
}
