/**
 * Where the voice lies on this computer: a folder of the machine and not of the roaming profile, as it is large. A
 * language counts as installed when its folder has its final name; it is filled under another one.
 */
import { mkdir, readdir, rm, rmdir } from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import { renameWithRetry } from '../../../shared/node/held-files';
import type { SpokenLanguage } from '../shared/spoken-words';
import { LANGUAGES } from '../shared/voice-setup';
import type { ListedFile, VoiceList } from './voice-list';

/** `build/installer.nsh` names the Windows folder too, to remove it with Drey. */
export function voiceRoot(env: NodeJS.ProcessEnv, platform: string = process.platform, home: string = os.homedir()): string {
  return platform === 'win32'
    ? path.join(env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'), 'Drey', 'voice')
    : path.join(env['XDG_DATA_HOME'] || path.join(home, '.local', 'share'), 'drey', 'voice');
}

export const drop = (folder: string): Promise<void> => rm(folder, { recursive: true, force: true, maxRetries: 5 });
const comingTo = (folder: string): string => `${folder}.coming`;
const leavingFrom = (folder: string): string => `${folder}.leaving`;

/** Gone at once under its name, so that half of it never counts as there; then deleted. */
export async function away(folder: string): Promise<void> {
  const leaving = leavingFrom(folder);
  await drop(leaving);
  await renameWithRetry(folder, leaving).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  });
  await drop(leaving);
}

/** What a crash left while a folder with this name came or went, and the folder above it where nothing else is in it. */
export async function sweep(folder: string): Promise<void> {
  const above = path.dirname(folder);
  await Promise.all([comingTo(folder), leavingFrom(folder), leavingFrom(above)].map(drop));
  await rmdir(above).catch(() => undefined);
}

/** Fills a folder under another name; it has its own when `fill` is through. */
export async function make(folder: string, fill: (folder: string) => Promise<void>): Promise<void> {
  const coming = comingTo(folder);
  await drop(coming);
  await mkdir(coming, { recursive: true });
  await fill(coming);
  await away(folder);
  await renameWithRetry(coming, folder);
}

export class VoicePlaces {
  constructor(
    readonly root: string,
    private readonly list: VoiceList,
  ) {}

  get programFolder(): string {
    return path.join(this.root, 'program', this.list.program.version);
  }

  get program(): string {
    return path.join(this.programFolder, this.list.program.name);
  }

  language(language: SpokenLanguage): string {
    const { folder, version } = this.list.languages[language];
    return path.join(this.root, folder, version);
  }

  /** What is loaded for a language and not yet installed. */
  loading(language: SpokenLanguage): string {
    return path.join(this.root, 'loading', this.list.languages[language].folder);
  }

  part(language: SpokenLanguage, file: ListedFile): string {
    return path.join(this.loading(language), `${file.sha256}.part`);
  }

  make(folder: string, fill: (folder: string) => Promise<void>): Promise<void> {
    return make(folder, fill);
  }

  /** Clears away what a crash left half done. Not while something is put in place. */
  async sweep(): Promise<void> {
    await Promise.all([this.programFolder, ...LANGUAGES.map((language) => this.language(language))].map(sweep));
  }

  async discard(language: SpokenLanguage): Promise<void> {
    await drop(this.loading(language));
  }

  async removeLanguage(language: SpokenLanguage): Promise<void> {
    await away(path.join(this.root, this.list.languages[language].folder));
    await this.discard(language);
  }

  async removeProgram(): Promise<void> {
    await away(path.join(this.root, 'program'));
  }

  /** Whether any language is left, whatever its version. */
  async holdsLanguages(): Promise<boolean> {
    const names = await readdir(this.root).catch((): string[] => []);
    return Object.values(this.list.languages).some(({ folder }) => names.includes(folder));
  }
}
