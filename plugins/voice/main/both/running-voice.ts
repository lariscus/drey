/**
 * One run of drey-voice, from its start to its end: loads once, then says one sentence at a time. It is ended as soon as
 * it does anything it should not: a frame that is none, a word about a sentence nobody asked for, silence.
 */
import type { BothFailure, BothResult, BothSentence } from './both-files';
import { FrameReader, type Frame } from './frames';
import type { VoiceChild } from './spawn-voice';

export interface VoiceLimits {
  /** Until the model is loaded: a cold disk and a virus scanner that reads 2.4 GB first. */
  readonly loadMs: number;
  /**
   * Without a sign in the first sentence of a run. The graphics card gets its programs then; the driver keeps them, so it
   * is quick until the driver or drey-voice is another one. A fast computer took 10 s to the first sound.
   */
  readonly firstMs: number;
  /** Without a sign in every other one. */
  readonly silentMs: number;
  /** From the word to stop until it has stopped; one step of the model takes less than a tenth of a second. */
  readonly stopMs: number;
  /** Until a killed process is gone. */
  readonly goneMs: number;
}

export const VOICE_LIMITS: VoiceLimits = { loadMs: 90_000, firstMs: 90_000, silentMs: 15_000, stopMs: 3_000, goneMs: 5_000 };

interface Saying {
  readonly id: number;
  readonly signal: AbortSignal;
  readonly onSound: (samples: Buffer) => void;
  readonly done: (result: BothResult) => void;
  sounded: boolean;
}

export class RunningVoice {
  /** Whether the model was loaded; false when the program ended before. */
  readonly loaded: Promise<boolean>;
  private tellLoaded: (loaded: boolean) => void = () => undefined;
  private readonly gone: Promise<void>;
  private isLoaded = false;
  private isOver = false;
  private saying: Saying | null = null;
  private last = 0;
  /** It has said a sentence to its end. */
  private isWarm = false;
  private voice: Buffer | null = null;
  private watch: NodeJS.Timeout | null = null;
  private readonly frames = new FrameReader();

  constructor(
    private readonly child: VoiceChild,
    private readonly limits: VoiceLimits,
  ) {
    this.loaded = new Promise((resolve) => (this.tellLoaded = resolve));
    this.gone = new Promise((resolve) => {
      const left = (): void => {
        this.over('died');
        resolve();
      };
      // `exit`, not `close`: the pipe can be held open by somebody else.
      child.once('exit', left);
      child.on('error', () => (child.pid === undefined ? left() : undefined)); // it never started
    });
    child.stdin.on('error', () => undefined); // it ended before it read the words; its end says why
    child.stdout.on('error', () => undefined);
    child.stdout.on('data', (chunk: Buffer) => this.take(chunk));
    this.wait(limits.loadMs, 'loading');
  }

  get alive(): boolean {
    return !this.isOver;
  }

  /** Says one sentence; the one before has to be done. Resolves when the program is done with it, also when `signal` stopped it. */
  say(sentence: BothSentence, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<BothResult> {
    if (this.isOver || !this.isLoaded || this.saying !== null) {
      return Promise.resolve({ kind: 'failed', why: 'died' });
    }
    const id = ++this.last;
    return new Promise((resolve) => {
      const stop = (): void => {
        this.tell({ stop: id });
        this.wait(this.limits.stopMs, 'silent');
      };
      signal.addEventListener('abort', stop, { once: true });
      const done = (result: BothResult): void => {
        signal.removeEventListener('abort', stop);
        this.saying = null;
        this.wait(null);
        resolve(result);
      };
      this.saying = { id, signal, onSound, done, sounded: false };
      this.wait(this.isWarm ? this.limits.silentMs : this.limits.firstMs, 'silent');
      this.useVoice(sentence.voice);
      const { text, language, temperature, seed } = sentence;
      this.tell({ id, text: Buffer.from(text, 'utf8').toString('utf8'), language, temperature, seed }); // half a character becomes a whole one
      if (signal.aborted) {
        stop();
      }
    });
  }

  /** Ends the program; false when Windows did not get rid of it in time. */
  async end(): Promise<boolean> {
    this.over('died');
    let late: NodeJS.Timeout | undefined;
    const tooLate = new Promise<false>((resolve) => (late = setTimeout(() => resolve(false), this.limits.goneMs)));
    const gone = await Promise.race([this.gone.then(() => true), tooLate]);
    clearTimeout(late);
    return gone;
  }

  private useVoice(voice: Buffer): void {
    if (this.voice === null || !this.voice.equals(voice)) {
      this.voice = Buffer.from(voice);
      this.tell({ voice: voice.toString('base64') });
    }
  }

  private tell(request: object): void {
    if (!this.isOver) {
      this.child.stdin.write(`${JSON.stringify(request)}\n`);
    }
  }

  private take(chunk: Buffer): void {
    if (this.isOver) {
      return;
    }
    const frames = this.frames.take(chunk);
    // What stands before the broken place is not used either: the program is not what it should be.
    if (frames === null) {
      this.over('strange');
      return;
    }
    for (const frame of frames) {
      if (this.isOver) {
        return;
      }
      if (!(this.isLoaded ? this.heard(frame) : this.heardLoading(frame))) {
        this.over('strange');
      }
    }
  }

  private heardLoading({ kind, id }: Frame): boolean {
    if (kind !== 'ready' || id !== 0) {
      return false; // also `failed`: it cannot load the model, and ends
    }
    this.isLoaded = true;
    this.wait(null);
    this.tellLoaded(true);
    return true;
  }

  /** False: a frame that has no business here. */
  private heard({ kind, id, content }: Frame): boolean {
    const { saying } = this;
    if (saying === null || saying.id !== id || kind === 'ready') {
      return false;
    }
    const { signal } = saying;
    if (kind === 'sound') {
      if (!signal.aborted) {
        this.watch?.refresh();
        saying.sounded = true;
        saying.onSound(content);
      }
      return true;
    }
    this.isWarm ||= kind === 'end';
    saying.done(signal.aborted ? { kind: 'stopped' } : kind === 'end' && saying.sounded ? { kind: 'said' } : { kind: 'failed', why: 'refused' });
    return true;
  }

  /** From here on nothing of it is heard, and it is ended. */
  private over(why: BothFailure): void {
    if (this.isOver) {
      return;
    }
    this.isOver = true;
    this.wait(null);
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.kill();
    this.tellLoaded(false);
    this.saying?.done(this.saying.signal.aborted ? { kind: 'stopped' } : { kind: 'failed', why });
  }

  private wait(ms: number | null, why: BothFailure = 'silent'): void {
    clearTimeout(this.watch ?? undefined);
    this.watch = ms === null || this.isOver ? null : setTimeout(() => this.over(why), ms);
  }
}
