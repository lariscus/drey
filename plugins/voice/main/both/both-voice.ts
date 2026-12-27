/**
 * The voice for both languages as the rest of the plugin sees it. It keeps one program with its model loaded, for the
 * time somebody needs it: the model takes 3 GB of the graphics card, and five to nine seconds to load. One sentence at a
 * time, in the order they were asked for.
 */
import { sameFiles, startBoth, type BothFiles, type BothResult, type BothSentence } from './both-files';
import { RunningVoice, VOICE_LIMITS, type VoiceLimits } from './running-voice';
import type { VoiceChild } from './spawn-voice';

const KEPT_MS = 5 * 60_000;
const stopped: BothResult = { kind: 'stopped' };

export class BothVoice {
  private running: { readonly voice: RunningVoice; readonly files: BothFiles } | null = null;
  /** Resolves when the program has nothing left to do. */
  private turn: Promise<unknown> = Promise.resolve();
  /** Raised by each `end()`: what was asked for before it starts no program after it. */
  private round = 0;
  private closed = false;
  private idle: NodeJS.Timeout | null = null;

  constructor(
    private readonly start: (files: BothFiles) => VoiceChild = startBoth,
    private readonly limits: VoiceLimits = VOICE_LIMITS,
    private readonly keptMs = KEPT_MS,
  ) {}

  /** Whether the program runs; it may still load. */
  get alive(): boolean {
    return this.running?.voice.alive === true;
  }

  /** Loads the model ahead of the first sentence; whether it is there now. */
  load(files: BothFiles): Promise<boolean> {
    return this.inTurn(async (round) => (await this.open(files, round)) !== null);
  }

  /** Says one sentence. Stopped by `signal` it resolves at once, and `onSound` is not called any more. Never rejects. */
  speak(files: BothFiles, sentence: BothSentence, onSound: (samples: Buffer) => void, signal: AbortSignal): Promise<BothResult> {
    if (signal.aborted) {
      return Promise.resolve(stopped);
    }
    const said = this.inTurn(async (round): Promise<BothResult> => {
      const voice = signal.aborted ? null : await this.open(files, round);
      if (signal.aborted) {
        return stopped;
      }
      return voice === null ? { kind: 'failed', why: 'loading' } : voice.say(sentence, onSound, signal);
    });
    return new Promise((resolve) => {
      const stop = (): void => resolve(stopped);
      signal.addEventListener('abort', stop, { once: true });
      void said.then((result) => {
        signal.removeEventListener('abort', stop);
        resolve(result);
      });
    });
  }

  /** Ends the program and gives the memory back; resolves when it is gone. */
  async end(): Promise<void> {
    this.round++;
    this.keep(false);
    await this.leave();
  }

  /** Ends it for good: nothing starts it again. */
  close(): Promise<void> {
    this.closed = true;
    return this.end();
  }

  private inTurn<T>(work: (round: number) => Promise<T>): Promise<T> {
    const { round } = this;
    const done = this.turn.then(async () => {
      this.keep(false);
      const result = await work(round);
      this.keep(true);
      return result;
    });
    this.turn = done;
    return done;
  }

  private async open(files: BothFiles, round: number): Promise<RunningVoice | null> {
    const { running } = this;
    if (running !== null && running.voice.alive && sameFiles(running.files, files)) {
      return (await running.voice.loaded) ? running.voice : null;
    }
    // Two of them would not fit on the card.
    if (!(await this.leave()) || this.closed || round !== this.round) {
      return null;
    }
    let child: VoiceChild;
    try {
      child = this.start(files);
    } catch {
      return null; // Windows refuses some programs, such as one a virus scanner blocks, before they are a process
    }
    const voice = new RunningVoice(child, this.limits);
    this.running = { voice, files };
    return (await voice.loaded) ? voice : null;
  }

  /** False: the program is still there although it was ended. */
  private async leave(): Promise<boolean> {
    const { running } = this;
    if (running === null) {
      return true;
    }
    const gone = await running.voice.end();
    if (gone && this.running === running) {
      this.running = null;
    }
    return gone;
  }

  private keep(starts: boolean): void {
    clearTimeout(this.idle ?? undefined);
    this.idle = starts && this.running !== null ? setTimeout(() => void this.end(), this.keptMs) : null;
    this.idle?.unref();
  }
}
