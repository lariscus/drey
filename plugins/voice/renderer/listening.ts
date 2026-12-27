/**
 * Listening in this window: one run at a time, from the press to the last word. The microphone is open only between
 * `ready` and the end of the run, however that comes: a press, a minute without a word, a hidden window, a locked
 * computer, a lost microphone or a recognition that ends.
 */
import type { DictationEnd, DictationListener } from '../../../shared/plugin-api/renderer';
import type { HeardSound, HeardWord, ListenAnswer, ListenFault } from '../shared/listening.js';
import type { MicrophoneListener, OpenMicrophone } from './microphone.js';
import { Pause } from './pause.js';

export interface ListeningDeps {
  open(on: MicrophoneListener): Promise<OpenMicrophone>;
  /** Asks the main side to begin the run of this number; `heard` tells what comes of it. */
  listen(run: number): Promise<ListenAnswer>;
  hear(sound: HeardSound): void;
  finish(run: number): void;
  /** Whether somebody can see that the microphone is on. */
  visible(): boolean;
  words: ListeningWords;
}

/** What is said to the user. */
export interface ListeningWords {
  fault(fault: ListenFault): string;
  readonly noMicrophone: string;
  readonly notOpened: string;
  silence(): void;
  broken(): void;
  failed(reason: string): void;
}

/** This long without a word, and the microphone goes off. */
export const SILENCE_MS = 60_000;
/** Louder than a quiet room, and so many tenths of a second of it without a word. */
const LOUD = 0.02;
const UNHEARD = 30;

export interface RunListener extends DictationListener {
  /** Nobody has spoken for so many seconds; told with every sound, once there are words. */
  pause?(seconds: number): void;
}

interface Run {
  readonly no: number;
  readonly on: RunListener;
  readonly pause: Pause;
  microphone: OpenMicrophone | null;
  /** The user or something else ended it; the last words may come. */
  closing: boolean;
  /** Said instead of `finished`, where the microphone went away. */
  reason: string | null;
  text: string;
  loud: number;
  silence: ReturnType<typeof setTimeout> | null;
}

export class Listening {
  /** The one that listens, and those whose last words are still to come. */
  private readonly runs = new Map<number, Run>();

  /** `last`: the numbers go on from there. Those of a page that was loaded again are others than before. */
  constructor(
    private readonly deps: ListeningDeps,
    private last = Date.now(),
  ) {}

  /** Whether a run waits for words. */
  get open(): boolean {
    return this.runs.size > 0;
  }

  start(on: RunListener): { finish(): void } {
    this.finish();
    const run: Run = { no: ++this.last, on, pause: new Pause(), microphone: null, closing: false, reason: null, text: '', loud: 0, silence: null };
    this.runs.set(run.no, run);
    void this.deps.listen(run.no).then(
      (answer) => (answer.kind === 'refused' ? this.refuse(run, this.deps.words.fault(answer.fault)) : undefined),
      () => this.refuse(run, this.deps.words.fault('blocked')),
    );
    return { finish: () => this.close(run) };
  }

  /** Ends the microphone, whoever dictates. */
  finish(): void {
    this.runs.forEach((run) => this.close(run));
  }

  /** The main side tells of the run. */
  heard(word: HeardWord): void {
    const run = this.runs.get(word.run);
    if (run === undefined) {
      return;
    }
    switch (word.kind) {
      case 'ready':
        void this.record(run);
        return;
      case 'words':
        run.pause.told(word.heard, word.text !== run.text);
        this.write(run, word.text);
        this.pause(run);
        return;
      case 'finished':
        this.write(run, word.text);
        this.end(run, run.reason === null ? { kind: 'finished' } : { kind: 'refused', reason: run.reason });
        return;
      case 'failed':
        this.fail(run, word.begun);
    }
  }

  private async record(run: Run): Promise<void> {
    if (run.closing) {
      return;
    }
    try {
      const microphone = await this.deps.open({ heard: (samples) => this.sound(run, samples), lost: () => this.lose(run) });
      if (!this.runs.has(run.no) || run.closing || !this.deps.visible()) {
        microphone.close();
        this.close(run);
        return;
      }
      run.microphone = microphone;
      this.wait(run);
      run.on.state('listening');
    } catch (error) {
      const missing = error instanceof DOMException && error.name === 'NotFoundError';
      this.deps.finish(run.no);
      this.refuse(run, missing ? this.deps.words.noMicrophone : this.deps.words.notOpened);
    }
  }

  private sound(run: Run, samples: Float32Array): void {
    if (run.microphone === null) {
      return;
    }
    this.deps.hear({ run: run.no, samples });
    const loudness = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
    run.on.level(loudness < LOUD / 5 ? 0 : Math.min(1, Math.sqrt(loudness) * 1.6));
    run.loud += loudness > LOUD ? 1 : 0;
    if (run.loud === UNHEARD && run.text === '') {
      run.on.state('unheard');
    }
    run.pause.sound(loudness);
    this.pause(run);
  }

  private pause(run: Run): void {
    if (run.text !== '' && run.microphone !== null) {
      run.on.pause?.(run.pause.length);
    }
  }

  private write(run: Run, text: string): void {
    if (text === run.text) {
      return;
    }
    if (run.text === '' && run.microphone !== null) {
      run.on.state('listening');
    }
    run.text = text;
    run.on.words(text);
    if (run.microphone !== null) {
      this.wait(run);
    }
  }

  /** The minute without a word begins anew. */
  private wait(run: Run): void {
    clearTimeout(run.silence ?? undefined);
    run.silence = setTimeout(() => {
      this.close(run);
      this.deps.words.silence();
    }, SILENCE_MS);
  }

  private lose(run: Run): void {
    if (run.microphone !== null) {
      run.reason = this.deps.words.noMicrophone;
      this.close(run);
    }
  }

  /** The microphone goes off now; what was heard is still written down. */
  private close(run: Run): void {
    if (!this.runs.has(run.no) || run.closing) {
      return;
    }
    run.closing = true;
    this.deps.finish(run.no);
    if (run.microphone === null) {
      this.end(run, { kind: 'finished' }); // it never heard anything
      return;
    }
    this.release(run);
    run.on.state('closing');
  }

  private fail(run: Run, begun: boolean): void {
    if (begun) {
      this.end(run, { kind: 'broken' });
      this.deps.words.broken();
    } else {
      const reason = this.deps.words.fault('blocked');
      this.refuse(run, reason);
      this.deps.words.failed(reason);
    }
  }

  private refuse(run: Run, reason: string): void {
    this.end(run, { kind: 'refused', reason });
  }

  private end(run: Run, end: DictationEnd): void {
    if (this.runs.delete(run.no)) {
      this.release(run);
      run.on.ended(end);
    }
  }

  private release(run: Run): void {
    clearTimeout(run.silence ?? undefined);
    run.microphone?.close();
    run.microphone = null;
  }
}
