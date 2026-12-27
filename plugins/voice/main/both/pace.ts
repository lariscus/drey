/**
 * Whether the voice for both languages keeps up with what is heard. Another program on the graphics card can slow it
 * down long after it was measured. It rests then and is tried again later: the card may be free by that time.
 */

/** So many sentences in a row that took longer than they sound. The first one of an answer is none of them: the card slept before it. */
const BEHIND = 3;
const REST_MS = 5 * 60_000;

export class Pace {
  private behind = 0;
  private first = true;
  private until = 0;
  private told = true;

  constructor(private readonly now: () => number) {}

  /** Seconds a sentence took to make, and seconds it is heard. */
  said(took: number, heard: number): void {
    const late = took > heard;
    if (!late || !this.first) {
      this.behind = late ? this.behind + 1 : 0;
    }
    this.first = false;
  }

  /** Another answer begins: one that was begun is read to its end. */
  next(): void {
    this.first = true;
    if (this.behind >= BEHIND) {
      this.behind = 0;
      this.until = this.now() + REST_MS;
      this.told = false;
    }
  }

  get rests(): boolean {
    return this.now() < this.until;
  }

  /** True the first time in each rest. */
  tell(): boolean {
    const first = !this.told;
    this.told = true;
    return first;
  }

  /** The user wants to hear it now. */
  again(): void {
    this.behind = this.until = 0;
  }
}
