/**
 * How long nobody has spoken, counted in the sound itself: words arrive late, on a busy computer seconds later, and must
 * not make the pause longer. The end of a sentence is often quieter than its beginning, so little is loud enough. A voice
 * that is quieter still is known by its words alone: it is counted in the sound the recognition has worked through.
 */

/** Quieter than this is no voice (the root mean square of a tenth of a second). */
const VOICE = 0.01;
/** Tenths of a second. A word is told at most so long after it was spoken: the program hears in stretches of 0.56 s. */
const TOLD_LATE = 11;

export class Pause {
  /** Tenths of a second since the microphone went on, up to the last sound, the last loud one and the last word. */
  private now = 0;
  private loud = 0;
  private word = 0;
  /** How far the recognition is. */
  private heard = 0;

  sound(loudness: number): void {
    this.now += 1;
    if (loudness > VOICE) {
      this.loud = this.now;
    }
  }

  /** The recognition has worked through `seconds` of the sound; `other`: with another word. */
  told(seconds: number, other: boolean): void {
    this.heard = Math.round(seconds * 10);
    if (other) {
      this.word = this.heard;
    }
  }

  /** Seconds. Something else that is loud, a fan or a keyboard, is known by the words that do not come. */
  get length(): number {
    const quiet = this.loud < this.word - TOLD_LATE;
    return Math.max(0, quiet ? this.heard - this.word : Math.max(this.now - this.loud, this.heard - this.word - TOLD_LATE)) / 10;
  }
}
