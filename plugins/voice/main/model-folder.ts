/**
 * The model as it lies on this computer: its description (`.yaml`), its two files and the voices beside them. A
 * published description names addresses on the web, and one that was moved names folders of the past, so the program gets
 * a copy of it in which every file is the one of the chosen folder. One that still names an address is refused: the
 * program would fetch it.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { VoiceFault } from '../shared/voice';

export interface VoiceModel {
  /** The description for the program, every file named by its place on this computer. */
  readonly description: string;
  readonly voices: readonly string[];
}

const FILE_LINE = /^(\s*)(weights_path\w*|tokenizer_path):[ \t]*(\S.*?)[ \t]*$/gm;
const ADDRESS = /^(?!\s*#).*\b(?:https?|hf):\/\//m;
const VOICE = '.safetensors';

/** The file's name of a path or an address, without a version behind an `@`. */
const nameOf = (place: string): string => (place.replace(/^["']|["']$/g, '').split(/[\\/]/).at(-1) ?? '').replace(/@.*$/, '');

export function localDescription(yaml: string, folder: string): { readonly text: string; readonly files: readonly string[] } {
  const files: string[] = [];
  const text = yaml.replace(FILE_LINE, (_all, indent: string, key: string, place: string) => {
    const name = nameOf(place);
    files.push(name);
    return `${indent}${key}: '${path.join(folder, name).replaceAll('\\', '/').replaceAll("'", "''")}'`;
  });
  return { text, files };
}

/** The description: in the folder, or beside it under its name, as the models are published. */
async function readDescription(folder: string, names: readonly string[]): Promise<string | null> {
  const inside = names.find((name) => /\.ya?ml$/i.test(name));
  const places = inside === undefined ? [`${folder}.yaml`, `${folder}.yml`] : [path.join(folder, inside)];
  for (const place of places) {
    const text = await readFile(place, 'utf8').catch(() => null);
    if (text !== null) {
      return text;
    }
  }
  return null;
}

export async function readModel(chosen: string): Promise<VoiceModel | VoiceFault> {
  const folder = path.resolve(chosen);
  const names = await readdir(folder).catch(() => null);
  if (names === null) {
    return 'model_gone';
  }
  const yaml = await readDescription(folder, names);
  if (yaml === null) {
    return 'model_no_description';
  }
  const { text, files } = localDescription(yaml, folder);
  if (ADDRESS.test(text)) {
    return 'model_remote';
  }
  if (files.length === 0 || files.some((name) => !names.includes(name))) {
    return 'model_incomplete';
  }
  const voices = names.filter((name) => name.toLowerCase().endsWith(VOICE) && !files.includes(name)).map((name) => name.slice(0, -VOICE.length));
  return voices.length === 0 ? 'model_no_voice' : { description: text, voices: voices.sort() };
}

export const voiceFile = (folder: string, voice: string): string => path.join(path.resolve(folder), `${voice}${VOICE}`);
