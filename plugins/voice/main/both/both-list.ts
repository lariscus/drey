/**
 * The files of the voice for both languages. The program is Drey's own (`plugins/voice/native`), the model Qwen3-TTS.
 * While the checksum of the program is empty, nothing is there to be started or offered.
 */
export interface BothFile {
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface BothList {
  /** Raised with every change of its files; the name of their folder. */
  readonly version: string;
  readonly program: BothFile;
  readonly talker: BothFile;
  readonly codec: BothFile;
  /** The voice that comes with the program. */
  readonly anna: Pick<BothFile, 'name' | 'bytes'>;
  /** Whether there is a place to fetch it from. */
  readonly offered: boolean;
}

export const BOTH_LIST: BothList = {
  version: '1',
  program: { name: 'drey-voice.exe', bytes: 0, sha256: '' },
  talker: { name: 'qwen-talker-1.7b-base-Q8_0.gguf', bytes: 2_079_448_256, sha256: '4b9a33a236908dd9435a42f7a396e38038329d053b704342a6413c08544c4fda' },
  codec: { name: 'qwen-tokenizer-12hz-Q8_0.gguf', bytes: 291_150_624, sha256: '1883beeed99348fc35e23dd225e9082f93f6f8c109330a33d935baa8acdbfd94' },
  anna: { name: 'anna.spk', bytes: 8_192 },
  offered: false,
};

export const bothBytes = ({ program, talker, codec, anna }: BothList): number => program.bytes + talker.bytes + codec.bytes + anna.bytes;
