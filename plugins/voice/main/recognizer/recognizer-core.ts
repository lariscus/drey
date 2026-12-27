/** The recognizer without its process and its model: which run is open, and what is told of it. */
import { HEARD_RATE, type ListeningLanguage } from '../../shared/listening';
import type { RecognizerCommand, RecognizerNotice } from './recognizer-words';

export interface Hearing {
  /** Takes sound and answers every word so far. */
  hear(samples: Float32Array): string;
  /** Answers every word, the last ones too. */
  finish(): string;
}

/** The program with its model. */
export interface Engine {
  begin(language: ListeningLanguage): Hearing;
  /** Gives back what the runs before took. */
  tidy(): void;
}

export class RecognizerCore {
  private engine: Engine | null = null;
  private open: { readonly run: number; readonly hearing: Hearing; samples: number } | null = null;

  constructor(
    private readonly load: (folder: string) => Engine,
    private readonly tell: (notice: RecognizerNotice) => void,
  ) {}

  handle(command: RecognizerCommand): void {
    switch (command.type) {
      case 'load':
        this.engine = this.load(command.folder);
        this.tell({ type: 'loaded' });
        return;
      case 'begin':
        this.finish();
        this.open = { run: command.run, hearing: this.loaded().begin(command.language), samples: 0 };
        return;
      case 'hear':
        this.hear(command.run, command.samples);
        return;
      case 'finish':
        if (this.open?.run === command.run) {
          this.finish();
        }
    }
  }

  private hear(run: number, samples: Float32Array): void {
    const { open } = this;
    if (open?.run !== run) {
      return;
    }
    const text = open.hearing.hear(samples);
    open.samples += samples.length;
    this.tell({ type: 'words', run, text, heard: open.samples / HEARD_RATE });
  }

  private finish(): void {
    const { open } = this;
    if (open !== null) {
      this.open = null;
      this.tell({ type: 'finished', run: open.run, text: open.hearing.finish() });
      this.loaded().tidy();
    }
  }

  private loaded(): Engine {
    if (this.engine === null) {
      throw new Error('the recognizer is not loaded');
    }
    return this.engine;
  }
}
