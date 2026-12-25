/**
 * Says samples faster in the same voice (WSOLA): the sound is laid together again from overlapping pieces that stand
 * closer than they stood, each moved a little to where its wave goes on from the piece before.
 */
import { SAMPLE_RATE } from '../shared/voice';
import { joined, type SoundStep } from './sound-shape';

/** Half a piece, 20 ms: what two pieces overlap. */
const HALF = SAMPLE_RATE / 50;
/** How far a piece may move: more than a period of a deep voice. */
const REACH = SAMPLE_RATE / 100;
/** The first look compares only each fourth sample at each fourth place. */
const COARSE = 4;
const RISE = Float32Array.from({ length: HALF }, (_one, at) => 0.5 - 0.5 * Math.cos((Math.PI * at) / HALF));

export class Faster implements SoundStep {
  private input: Int16Array = new Int16Array(0);
  /** The place of `input[0]` in the whole sentence. */
  private from = 0;
  private taken = 0;
  private given = 0;
  private piece = 0;
  /** Where the sound of the last piece goes on. */
  private goesOn = 0;

  constructor(private readonly speed: number) {}

  take(samples: Int16Array): Int16Array {
    this.taken += samples.length;
    this.input = joined([this.input, samples]);
    return this.speed === 1 ? this.passOn() : this.lay();
  }

  /** The whole sentence is exactly as long as `speed` promises. */
  end(): Int16Array {
    const missing = Math.round(this.taken / this.speed) - this.given;
    if (missing <= 0) {
      return new Int16Array(0);
    }
    this.input = joined([this.input, new Int16Array(4 * HALF + 2 * REACH + Math.ceil(missing * this.speed))]);
    return this.lay().slice(0, missing);
  }

  private passOn(): Int16Array {
    const all = this.input;
    this.input = new Int16Array(0);
    this.given += all.length;
    return all;
  }

  private lay(): Int16Array {
    const parts: Int16Array[] = [];
    for (;;) {
      const near = Math.round(this.piece * HALF * this.speed);
      if (Math.max(near + REACH, this.goesOn) + 2 * HALF > this.from + this.input.length) {
        break;
      }
      const at = this.piece === 0 ? 0 : this.best(near);
      parts.push(this.blend(this.goesOn, at));
      this.goesOn = at + HALF;
      this.piece += 1;
      this.forget(Math.min(this.goesOn, Math.round(this.piece * HALF * this.speed) - REACH));
    }
    const out = joined(parts);
    this.given += out.length;
    return out;
  }

  /** The end of one piece fades into the beginning of the next. */
  private blend(old: number, next: number): Int16Array {
    const out = new Int16Array(HALF);
    for (let at = 0; at < HALF; at++) {
      const rise = RISE[at]!;
      out[at] = Math.round(this.input[old - this.from + at]! * (1 - rise) + this.input[next - this.from + at]! * rise);
    }
    return out;
  }

  /** The place around `near` whose wave is most like the one that would go on. */
  private best(near: number): number {
    const rough = this.search(near, REACH, COARSE);
    return this.search(rough, COARSE - 1, 1);
  }

  private search(middle: number, reach: number, step: number): number {
    let best = middle;
    let most = -Infinity;
    for (let place = Math.max(this.from, middle - reach); place <= middle + reach; place += step) {
      const alike = this.alike(place, step);
      if (alike > most) {
        most = alike;
        best = place;
      }
    }
    return best;
  }

  private alike(place: number, step: number): number {
    const a = this.goesOn - this.from;
    const b = place - this.from;
    let product = 0;
    let power = 1;
    for (let at = 0; at < HALF; at += step) {
      const sample = this.input[b + at]!;
      product += this.input[a + at]! * sample;
      power += sample * sample;
    }
    return product / Math.sqrt(power);
  }

  private forget(before: number): void {
    const count = Math.max(0, before - this.from);
    this.input = this.input.slice(count);
    this.from += count;
  }
}
