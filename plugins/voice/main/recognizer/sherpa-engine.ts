/**
 * sherpa-onnx with the Nemotron model. Its native part is loaded from the folder Drey put it in, without the package
 * around it: that would look for it in the app.
 */
import path from 'node:path';
import { HEARD_RATE, type ListeningLanguage } from '../../shared/listening';
import type { Engine, Hearing } from './recognizer-core';

/** The few functions of the native part that are used; what they hand out is opaque. */
interface Sherpa {
  createOnlineRecognizer(config: object): object;
  createOnlineStream(recognizer: object): object;
  onlineStreamSetOption(stream: object, name: string, value: string): void;
  acceptWaveformOnline(stream: object, sound: { readonly samples: Float32Array; readonly sampleRate: number }): void;
  isOnlineStreamReady(recognizer: object, stream: object): boolean;
  decodeOnlineStream(recognizer: object, stream: object): void;
  getOnlineStreamResultAsJson(recognizer: object, stream: object): string;
  inputFinished(stream: object): void;
}

/** The model hears in stretches of 0.56 s: with this silence behind it, the last word is in a whole one. */
const BEHIND = HEARD_RATE;

const configOf = (folder: string): object => ({
  featConfig: { sampleRate: HEARD_RATE, featureDim: 80 },
  modelConfig: {
    transducer: { encoder: path.join(folder, 'encoder.onnx'), decoder: path.join(folder, 'decoder.onnx'), joiner: path.join(folder, 'joiner.onnx') },
    tokens: path.join(folder, 'tokens.txt'),
    // More would keep the computer busy for a tenth of a second.
    numThreads: 1,
    provider: 'cpu',
    debug: 0,
  },
  decodingMethod: 'greedy_search',
});

export function sherpaEngine(folder: string): Engine {
  const native = { exports: {} as Sherpa };
  process.dlopen(native, path.join(folder, 'sherpa-onnx.node'));
  const sherpa = native.exports;
  const recognizer = sherpa.createOnlineRecognizer(configOf(folder));
  return {
    begin: (language) => new SherpaHearing(sherpa, recognizer, language),
    // A stream is freed with the object that stands for it, which looks small to Node.
    tidy: () => void setImmediate(() => globalThis.gc?.()),
  };
}

class SherpaHearing implements Hearing {
  private readonly stream: object;

  constructor(
    private readonly sherpa: Sherpa,
    private readonly recognizer: object,
    language: ListeningLanguage,
  ) {
    this.stream = sherpa.createOnlineStream(recognizer);
    sherpa.onlineStreamSetOption(this.stream, 'language', language);
  }

  hear(samples: Float32Array): string {
    this.sherpa.acceptWaveformOnline(this.stream, { samples, sampleRate: HEARD_RATE });
    return this.words();
  }

  finish(): string {
    this.sherpa.acceptWaveformOnline(this.stream, { samples: new Float32Array(BEHIND), sampleRate: HEARD_RATE });
    this.sherpa.inputFinished(this.stream);
    return this.words();
  }

  private words(): string {
    while (this.sherpa.isOnlineStreamReady(this.recognizer, this.stream)) {
      this.sherpa.decodeOnlineStream(this.recognizer, this.stream);
    }
    const { text } = JSON.parse(this.sherpa.getOnlineStreamResultAsJson(this.recognizer, this.stream)) as { readonly text: string };
    return text.trim().replace(/\s+/g, ' ');
  }
}
