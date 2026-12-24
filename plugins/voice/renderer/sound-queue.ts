/** Plays samples one after the other through Web Audio, without a gap, and falls silent at once when it is emptied. */
import { SAMPLE_RATE } from '../shared/voice.js';

/** What the queue needs of an `AudioContext`. */
export type SoundOutput = Pick<AudioContext, 'currentTime' | 'destination' | 'createBuffer' | 'createBufferSource' | 'close'>;

/** Between the first samples and their sound, so that the next ones are there in time. */
const LEAD_S = 0.08;

export class SoundQueue {
  private output: SoundOutput | null = null;
  private readonly playing = new Set<AudioBufferSourceNode>();
  /** When the last sample that was handed over ends, on the clock of the output. */
  private endsAt = 0;

  constructor(private readonly open: () => SoundOutput) {}

  play(samples: Uint8Array): void {
    const count = samples.byteLength >> 1;
    if (count === 0) {
      return;
    }
    const output = (this.output ??= this.open());
    const buffer = output.createBuffer(1, count, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    const view = new DataView(samples.buffer, samples.byteOffset, samples.byteLength);
    for (let index = 0; index < count; index++) {
      channel[index] = view.getInt16(index * 2, true) / 32_768;
    }
    const source = output.createBufferSource();
    source.buffer = buffer;
    source.connect(output.destination);
    source.onended = () => this.playing.delete(source);
    this.playing.add(source);
    const at = this.startsAt(output);
    source.start(at);
    this.endsAt = at + count / SAMPLE_RATE;
  }

  /** Silence behind what was handed over. */
  pause(ms: number): void {
    if (this.output !== null) {
      this.endsAt = this.startsAt(this.output) + ms / 1000;
    }
  }

  /** Seconds of sound that are still to be heard. */
  ahead(): number {
    return this.output === null ? 0 : Math.max(0, this.endsAt - this.output.currentTime);
  }

  /** Silent now; the sound device is given back. */
  clear(): void {
    const { output } = this;
    this.output = null;
    this.endsAt = 0;
    for (const source of this.playing) {
      source.onended = null;
      source.stop();
    }
    this.playing.clear();
    void output?.close().catch(() => undefined);
  }

  private startsAt(output: SoundOutput): number {
    return this.endsAt > output.currentTime ? this.endsAt : output.currentTime + LEAD_S;
  }
}
