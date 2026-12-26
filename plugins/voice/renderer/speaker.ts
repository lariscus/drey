/**
 * Says pieces one after the other: hands each sentence to the main side, plays what comes back, and prepares the next one
 * while the last is still heard. `stop` ends all of it at once.
 */
import type { SpokenPiece } from '../shared/spoken.js';
import type { SpokenLanguage } from '../shared/spoken-words.js';
import { KEPT_SILENCE_MS, type SoundChunk, type SpeakRequest, type SpeakResult } from '../shared/voice.js';
import type { SoundQueue } from './sound-queue.js';

export interface SpeakerDeps {
  readonly queue: Pick<SoundQueue, 'play' | 'pause' | 'ahead' | 'clear'>;
  speak(request: SpeakRequest): Promise<SpeakResult>;
  /** Ends the sentence the main side is making. */
  halt(): void;
  /** It began or ended to speak. */
  changed(): void;
  /** A sentence could not be said; what waited behind it is dropped. */
  failed(words: string): void;
}

/** This much sound is prepared at most: enough to never wait, little enough to throw away. */
const AHEAD_S = 8;
const LOOK_MS = 100;

export class Speaker {
  private waiting: (SpokenPiece & { readonly language: SpokenLanguage })[] = [];
  /** The sentence whose sound is taken; every stop makes the ones before it strangers. */
  private id = 0;
  private active = false;
  private run = 0;

  constructor(private readonly deps: SpeakerDeps) {}

  /** From the first piece until its last sound is heard. */
  get speaking(): boolean {
    return this.active;
  }

  say(pieces: readonly SpokenPiece[], language: SpokenLanguage): void {
    this.waiting.push(...pieces.map((piece) => ({ ...piece, language })));
    if (!this.active && this.waiting.length > 0) {
      this.active = true;
      this.deps.changed();
      void this.work(this.run);
    }
  }

  sound({ id, samples }: SoundChunk): void {
    if (this.active && id === this.id) {
      this.deps.queue.play(samples);
    }
  }

  stop(): void {
    this.waiting = [];
    if (!this.active) {
      return;
    }
    this.run += 1;
    this.id += 1;
    this.active = false;
    this.deps.queue.clear();
    this.deps.halt();
    this.deps.changed();
  }

  private async work(run: number): Promise<void> {
    const { queue } = this.deps;
    while (run === this.run) {
      const piece = queue.ahead() < AHEAD_S ? this.waiting.shift() : undefined;
      if (piece !== undefined) {
        await this.one(run, piece);
      } else if (this.waiting.length === 0 && queue.ahead() === 0) {
        this.active = false;
        queue.clear();
        this.deps.changed();
        return;
      } else {
        await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
      }
    }
  }

  private async one(run: number, piece: SpokenPiece & { readonly language: SpokenLanguage }): Promise<void> {
    this.id += 1;
    const result = await this.deps.speak({ id: this.id, text: piece.text, language: piece.language }).catch((error: unknown): SpeakResult => ({ kind: 'failed', words: error instanceof Error ? error.message : String(error) }));
    if (run !== this.run) {
      return;
    }
    if (result.kind === 'said') {
      this.deps.queue.pause(Math.max(0, piece.pause - KEPT_SILENCE_MS));
    } else if (result.kind === 'failed') {
      this.waiting = [];
      this.deps.failed(result.words);
    }
  }
}
