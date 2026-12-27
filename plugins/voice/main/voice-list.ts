/**
 * The files Drey fetches for the voice: the only source of what is loaded and started. Every address names a fixed
 * version, every file its size and its SHA-256. Program and models: Pocket TTS by Kyutai.
 */
import type { SpokenLanguage } from '../shared/spoken-words';
import type { FileKind } from '../shared/voice-setup';

export interface ListedFile {
  /** Its name in the folder of the language. */
  readonly name: string;
  readonly kind: FileKind;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ListedEntry {
  /** Its path in the archive, only compared, and its name in Drey's folder. */
  readonly entry: string;
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ListedArchive extends ListedFile {
  readonly packed: 'gzip' | 'bzip2';
  /** The files that are taken out of it. */
  readonly entries: readonly ListedEntry[];
}

export interface ListedProgram {
  readonly version: string;
  readonly archive: ListedFile;
  /** The one file that is taken out of the archive. */
  readonly entry: string;
  readonly name: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ListedLanguage {
  /** The name of its folder. */
  readonly folder: string;
  /** Raised with every change of its files. */
  readonly version: string;
  readonly files: readonly ListedFile[];
  readonly voices: readonly { readonly id: string; readonly label: string }[];
}

export interface VoiceList {
  /** Where a file may come from: a host, or with a leading dot every host under it. */
  readonly hosts: readonly string[];
  readonly program: ListedProgram;
  readonly languages: Readonly<Record<SpokenLanguage, ListedLanguage>>;
}

const RELEASE = 'https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.1';
const MODELS = 'https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/0fc18535ef60b43603130f82832a2b6dbbe6b04b/languages';
const WINDOWS = 'pocket-tts-3.3.0-x86_64-pc-windows-msvc';

export const VOICE_LIST: VoiceList = {
  hosts: ['github.com', 'release-assets.githubusercontent.com', 'huggingface.co', '.cdn.hf.co'],
  program: {
    version: '3.3.0',
    archive: { name: `${WINDOWS}.zip`, kind: 'program', url: `${RELEASE}/${WINDOWS}.zip`, bytes: 7_914_990, sha256: '98753041f2e65744b989776f87bccb93f1f574a08afe1890c5427ec94cd6309c' },
    entry: `${WINDOWS}/pocket-tts.exe`,
    name: 'pocket-tts.exe',
    bytes: 22_080_000,
    sha256: '813cabfc2f8fc7a4e5310deda6025426b3164610dd9f3c3098a6078e5cc1895a',
  },
  languages: {
    de: {
      folder: 'german',
      version: '1',
      files: [
        { name: 'model.safetensors', kind: 'model', url: `${MODELS}/german/model.safetensors`, bytes: 219_029_196, sha256: '9fe42605604832349e3f495177bde56b77ae8fee73b2ed4b63236092ccde7621' },
        { name: 'tokenizer.json', kind: 'model', url: `${MODELS}/german/tokenizer.json`, bytes: 245_966, sha256: '2d77849811e3d1b6ae80e5b11b203f57e1847901104d8a0573b34f46f8dddb53' },
        { name: 'anna.safetensors', kind: 'voice', url: `${MODELS}/german/embeddings/anna.safetensors`, bytes: 7_620_408, sha256: '54e036b70a09478ed11a5108c1e651c6d59ddd63db8191ad9b8264c0cc0d677e' },
      ],
      voices: [{ id: 'anna', label: 'Anna' }],
    },
    en: {
      folder: 'english',
      version: '1',
      files: [
        { name: 'model.safetensors', kind: 'model', url: `${MODELS}/english/model.safetensors`, bytes: 219_029_196, sha256: '4c56cbd171c63e8a26ea61f5d48b8a0cd8f3c51f4652c0ab9a19bfcced8c931d' },
        { name: 'tokenizer.json', kind: 'model', url: `${MODELS}/english/tokenizer.json`, bytes: 245_020, sha256: 'f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687' },
        { name: 'anna.safetensors', kind: 'voice', url: `${MODELS}/english/embeddings/anna.safetensors`, bytes: 7_620_408, sha256: '626a19a37e3cbf5cac1e6893748c3f0dd2081b26b1ce787ae0deb42cb1ddb7f6' },
      ],
      voices: [{ id: 'anna', label: 'Anna' }],
    },
  },
};

/** Whether the list has a program for this system: only Windows on an ordinary processor so far. */
export const installableOn = (platform: string, arch: string): boolean => platform === 'win32' && arch === 'x64';

/** Whether a file may be fetched from this address: https alone, a listed host, no port and no sign-in of its own. */
export function mayFetch(address: string, hosts: readonly string[]): boolean {
  const url = URL.parse(address);
  if (url === null || url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return false;
  }
  return hosts.some((host) => (host.startsWith('.') ? url.hostname.endsWith(host) : url.hostname === host));
}

export const bytesOf = (files: readonly { readonly bytes: number }[]): number => files.reduce((sum, { bytes }) => sum + bytes, 0);
