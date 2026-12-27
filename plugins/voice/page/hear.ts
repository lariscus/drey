/**
 * The end of the microphone's line, on the window's thread for sound: gathers a tenth of a second of its samples and
 * hands them to the window. A program of its own, as the window loads it into that thread. Nothing is kept.
 */
interface Processor {
  readonly port: MessagePort;
}
declare const AudioWorkletProcessor: new () => Processor;
declare const registerProcessor: (name: string, processor: new () => Processor) => void;

const STRETCH = 1_600;

class Hear extends AudioWorkletProcessor {
  private samples = new Float32Array(STRETCH);
  private filled = 0;

  process([input]: readonly (readonly Float32Array[])[]): boolean {
    const channel = input?.[0];
    if (channel !== undefined) {
      for (const sample of channel) {
        this.samples[this.filled++] = sample;
        if (this.filled === STRETCH) {
          this.port.postMessage(this.samples, [this.samples.buffer]);
          this.samples = new Float32Array(STRETCH);
          this.filled = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('drey-hear', Hear);
