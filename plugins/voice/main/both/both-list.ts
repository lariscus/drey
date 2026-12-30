/**
 * What Drey fetches for the voice for both languages: the only source of what is loaded and started. The program is
 * Drey's own (`plugins/voice/native`), the model Qwen3-TTS. Its
 * address comes with the release that has it; without one nothing is offered.
 */
import type { ListedSet } from '../set-files';
import type { ListedArchive, ListedEntry, ListedFile } from '../voice-list';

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
/** Of what the program and Anna are made from: they have to come with them. */
export const LICENCES: readonly string[] = ['LICENSE-qwentts.txt', 'LICENSE-ggml.txt', 'LICENSE-yyjson.txt', 'LICENSE-anna.txt'];

/** The program of the build at `3a1a91e0`. The archive gets its size and checksum with the release. */
const BUILT: readonly ListedEntry[] = [
  { entry: PROGRAM, name: PROGRAM, bytes: 43_713_024, sha256: 'f45779460c839881480552f65d28a9f6d7ab85ecc12083fc8a3a93d3873c1b2a' },
  { entry: 'LICENSE-qwentts.txt', name: 'LICENSE-qwentts.txt', bytes: 1_087, sha256: 'cddbecd5db98ec5bd44af3e7221b6d44c3e9fed1c92940a3be5b0080c9b86475' },
  { entry: 'LICENSE-ggml.txt', name: 'LICENSE-ggml.txt', bytes: 1_099, sha256: 'bcd8ec749126d45cb06737d0690295d73df4b6e7e194205bcf91190368f27285' },
  { entry: 'LICENSE-yyjson.txt', name: 'LICENSE-yyjson.txt', bytes: 1_087, sha256: '2c85004885013db1cbdb60e56ab7eaa9147d5ce85cdc84ace3a41b7ee5012ac8' },
  { entry: ANNA, name: ANNA, bytes: 8_192, sha256: '0eb12a59c5b91b07b340389d73961317e574968e97c40cdeb37c253ee7a1de3b' },
  { entry: 'LICENSE-anna.txt', name: 'LICENSE-anna.txt', bytes: 829, sha256: '3132f4f0502d2fff2a37db9a946b1963ef3932c79b3ebce6c043c6e108dd040d' },
];

const MODEL = 'https://huggingface.co/Serveurperso/Qwen3-TTS-GGUF/resolve/968442208ea86f312b6b67ac8ef0c1b551967e35';

export const BOTH_LIST: BothList = {
  version: '1',
  hosts: ['github.com', 'release-assets.githubusercontent.com', 'huggingface.co', '.cdn.hf.co'],
  program: { name: 'drey-voice-win-x64.tar.gz', kind: 'program', url: 'https://github.com/lariscus/drey/releases/download/voice-program-1/drey-voice-win-x64.tar.gz', bytes: 13_374_053, sha256: '0bf11ed815e755a3fc823f22364e525867c7d39a26b319e43a9a50be267b89a6', packed: 'gzip', entries: BUILT },
  talker: { name: 'qwen-talker-1.7b-base-Q8_0.gguf', kind: 'model', url: `${MODEL}/qwen-talker-1.7b-base-Q8_0.gguf`, bytes: 2_079_448_256, sha256: '4b9a33a236908dd9435a42f7a396e38038329d053b704342a6413c08544c4fda' },
  codec: { name: 'qwen-tokenizer-12hz-Q8_0.gguf', kind: 'model', url: `${MODEL}/qwen-tokenizer-12hz-Q8_0.gguf`, bytes: 291_150_624, sha256: '1883beeed99348fc35e23dd225e9082f93f6f8c109330a33d935baa8acdbfd94' },
};

/** Whether there is anything to fetch. */
export const offers = ({ program, talker, codec }: BothList): boolean => [program, talker, codec].every(({ url }) => url !== '');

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
