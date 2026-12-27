/** What an installation of the voice for both languages brings, small, and the list that names it. */
import { gzipSync } from 'node:zlib';
import { BOTH_LIST, type BothList } from '../plugins/voice/main/both/both-list';
import type { ListedFile } from '../plugins/voice/main/voice-list';
import { tarOf } from './recognition-files';
import { sha256, type VoiceHosts } from './voice-hosts';

type Files = Readonly<Record<string, Buffer>>;

export const spk = (first = 1): Buffer => {
  const voice = Buffer.alloc(8_192);
  voice.writeFloatLE(first, 0);
  return voice;
};

/** `model`: the name of the model that speaks; it says how the stand-in starts. */
export const bothFiles = (model = 'talker'): Files => ({ 'drey-voice.exe': Buffer.from('program'), 'anna.spk': spk(), [model]: Buffer.from('it talks'), 'codec': Buffer.from('it sounds') });

/** The list over `files`; `hosts` has them. */
export function bothListOf(files: Files, model = 'talker', hosts?: VoiceHosts): BothList {
  const listed = (name: string, kind: ListedFile['kind'], url: string, data: Buffer): ListedFile => {
    hosts?.file(url, data);
    return { name, kind, url, bytes: data.length, sha256: sha256(data) };
  };
  const inside = { 'drey-voice.exe': files['drey-voice.exe']!, 'anna.spk': files['anna.spk']! };
  return {
    ...BOTH_LIST,
    program: { ...listed('drey-voice.tar.gz', 'program', 'https://github.com/drey-voice.tar.gz', gzipSync(tarOf(inside))), packed: 'gzip', entries: Object.entries(inside).map(([name, data]) => ({ entry: name, name, bytes: data.length, sha256: sha256(data) })) },
    talker: listed(model, 'model', 'https://huggingface.co/talker', files[model]!),
    codec: listed('codec', 'model', 'https://huggingface.co/codec', files['codec']!),
  };
}
