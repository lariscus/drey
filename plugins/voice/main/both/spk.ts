/**
 * Voices for both languages: a `.spk` file is 2,048 numbers that describe a voice. Whoever has the file can let any
 * sentence be said in that voice, so it is read when it is needed, copied nowhere and named in no log.
 */
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';

const VOICE = '.spk';
const BYTES = 8_192;

/** The voice in a file; null: it is none. */
export async function readSpk(file: string): Promise<Buffer | null> {
  const handle = await open(file, 'r').catch(() => null);
  if (handle === null) {
    return null;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size !== BYTES) {
      return null;
    }
    const voice = await handle.readFile();
    return voice.length === BYTES && isFinite(voice) ? voice : null;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

function isFinite(voice: Buffer): boolean {
  for (let at = 0; at < voice.length; at += 4) {
    if (!Number.isFinite(voice.readFloatLE(at))) {
      return false;
    }
  }
  return true;
}

/** The voices in the user's model folder, by the names of their files. */
export async function spkNames(folder: string): Promise<readonly string[]> {
  const names = (await readdir(folder).catch((): string[] => [])).filter((name) => name.toLowerCase().endsWith(VOICE)).sort();
  const voices = await Promise.all(names.map((name) => readSpk(path.join(folder, name))));
  return names.filter((_name, index) => voices[index] !== null);
}

export const spkLabel = (name: string): string => name.slice(0, -VOICE.length);
