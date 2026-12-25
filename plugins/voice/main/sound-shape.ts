/**
 * What is done to the sound of a sentence between the program and the window: the silence around it goes, and it is
 * said faster without a higher voice. All of it on the stream, while the sentence is still made.
 */
import { KEPT_SILENCE_MS, SAMPLE_RATE } from '../shared/voice';

/** A step the samples pass; `end` gives what it kept back. */
export interface SoundStep {
  take(samples: Int16Array): Int16Array;
  end(): Int16Array;
}

const FRAME = SAMPLE_RATE / 100;
const level = (decibel: number): number => 32_768 * 10 ** (decibel / 20);
/** Speech has begun when it is this loud for {@link BEGIN_FRAMES}: a breath or a click alone is none. */
const BEGIN = level(-38);
const BEGIN_FRAMES = 3;
/** Quieter than this is silence, before the first word and behind the last. */
const QUIET = level(-46);
/** A word may begin softly (h, f): this much before the loud part is looked at. */
const SOFT_FRAMES = 12;
/** Kept on each side of the words, so that no consonant is cut. */
const KEPT_FRAMES = KEPT_SILENCE_MS / 2 / 10;
const FADE = FRAME;

const NOTHING = new Int16Array(0);

export function joined(parts: readonly Int16Array[]): Int16Array {
  const all = new Int16Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

function loudness(samples: Int16Array, frame: number): number {
  let sum = 0;
  for (let at = frame * FRAME; at < (frame + 1) * FRAME; at++) {
    sum += samples[at]! ** 2;
  }
  return Math.sqrt(sum / FRAME);
}

/** Drops the silence before the first word and behind the last; a pause inside the sentence stays as it is. */
export class TrimSilence implements SoundStep {
  private kept: Int16Array = NOTHING;
  private begun = false;

  take(samples: Int16Array): Int16Array {
    this.kept = joined([this.kept, samples]);
    if (!this.begun && !this.begin()) {
      return NOTHING;
    }
    // Up to the last word so far; the silence behind it waits until it is known whether another one follows.
    return this.give(this.lastSound() * FRAME);
  }

  end(): Int16Array {
    if (!this.begun) {
      return this.give(this.kept.length); // nothing loud in it: better a whisper than a missing sentence
    }
    const rest = this.give(Math.min(this.kept.length, (this.lastSound() + KEPT_FRAMES) * FRAME));
    for (let back = 0; back < Math.min(FADE, rest.length); back++) {
      const at = rest.length - 1 - back;
      rest[at] = Math.round((rest[at]! * back) / FADE);
    }
    return rest;
  }

  private begin(): boolean {
    const frames = Math.floor(this.kept.length / FRAME);
    let loud = 0;
    for (let frame = 0; frame < frames; frame++) {
      loud = loudness(this.kept, frame) >= BEGIN ? loud + 1 : 0;
      if (loud === BEGIN_FRAMES) {
        this.cutBefore(frame + 1 - BEGIN_FRAMES);
        return true;
      }
    }
    return false;
  }

  private cutBefore(loud: number): void {
    let first = loud;
    while (first > Math.max(0, loud - SOFT_FRAMES) && loudness(this.kept, first - 1) >= QUIET) {
      first -= 1;
    }
    this.kept = this.kept.slice(Math.max(0, first - KEPT_FRAMES) * FRAME);
    for (let at = 0; at < FADE; at++) {
      this.kept[at] = Math.round((this.kept[at]! * at) / FADE);
    }
    this.begun = true;
  }

  /** How many frames there are up to the last one that is no silence. */
  private lastSound(): number {
    let frame = Math.floor(this.kept.length / FRAME);
    while (frame > 0 && loudness(this.kept, frame - 1) < QUIET) {
      frame -= 1;
    }
    return frame;
  }

  private give(count: number): Int16Array {
    const given = this.kept.slice(0, count);
    this.kept = this.kept.slice(count);
    return given;
  }
}
