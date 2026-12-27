/**
 * What Drey fetches for the voice for both languages: the only source of what is loaded and started. The program is
 * Drey's own (`plugins/voice/native`), the model Qwen3-TTS. While the checksum of the program is empty, nothing is offered.
 */
import type { ListedSet } from '../set-files';
import type { ListedArchive, ListedFile } from '../voice-list';

export interface BothList {
  /** Raised with every change of its files; the name of their folder. */
  readonly version: string;
  readonly hosts: readonly string[];
  /** The program with the voice Anna and the licences of what it is built from. */
  readonly program: ListedArchive;
  /** The model that speaks. */
  readonly talker: ListedFile;
  /** The model that turns its codes into sound. */
  readonly codec: ListedFile;
}

export const PROGRAM = 'drey-voice.exe';
export const ANNA = 'anna.spk';
/** Of what the program is built from: they have to come with it. */
export const LICENCES: readonly string[] = ['LICENSE-qwentts.txt', 'LICENSE-ggml.txt', 'LICENSE-yyjson.txt'];

export const BOTH_LIST: BothList = {
  version: '1',
  hosts: ['github.com', 'release-assets.githubusercontent.com', 'huggingface.co', '.cdn.hf.co'],
  program: { name: 'drey-voice-win-x64.tar.gz', kind: 'program', url: '', bytes: 0, sha256: '', packed: 'gzip', entries: [] },
  talker: { name: 'qwen-talker-1.7b-base-Q8_0.gguf', kind: 'model', url: '', bytes: 2_079_448_256, sha256: '4b9a33a236908dd9435a42f7a396e38038329d053b704342a6413c08544c4fda' },
  codec: { name: 'qwen-tokenizer-12hz-Q8_0.gguf', kind: 'model', url: '', bytes: 291_150_624, sha256: '1883beeed99348fc35e23dd225e9082f93f6f8c109330a33d935baa8acdbfd94' },
};

/** Whether there is anything to fetch. */
export const offers = ({ program }: BothList): boolean => program.sha256 !== '';

/** The list as an installation wants it; it reads the list each time. */
export const bothSet = (list: BothList): ListedSet => ({
  name: 'both',
  get version() {
    return list.version;
  },
  get archives() {
    return [list.program] as const;
  },
  get files() {
    return [list.talker, list.codec];
  },
});
