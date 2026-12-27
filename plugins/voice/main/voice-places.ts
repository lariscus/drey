/**
 * Where the voice lies on this computer: a folder of the machine and not of the roaming profile, as it is large. A
 * language counts as installed when its folder has its final name; it is filled under another one.
 */
import { mkdir, open, readdir, rm, rmdir } from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import { isEntryInUseError, renameWithRetry, retryWhileHeld } from '../../../shared/node/held-files';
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
/** Where a folder is filled. */
export const comingTo = (folder: string): string => `${folder}.coming`;
const leavingFrom = (folder: string): string => `${folder}.leaving`;

/** Another program, such as a second Drey, uses a file that has to go. */
export class InUse extends Error {}

export const busyOr = (error: unknown): 'busy' => {
  if (error instanceof InUse) {
    return 'busy';
  }
  throw error;
};

const orInUse = (error: unknown): never => {
  throw isEntryInUseError(error) || (error as NodeJS.ErrnoException).code === 'ETXTBSY' ? new InUse(String(error)) : error;
};
const unlessMissing = (error: NodeJS.ErrnoException): void => {
  if (error.code !== 'ENOENT') {
    throw error;
  }
};
/** Deletes what nobody should use any more. */
const clear = (folder: string): Promise<void> => drop(folder).catch(orInUse);

/**
 * Throws `InUse` when a program runs from this folder or has a library of it loaded. Windows lets the folder be renamed
 * all the same and only refuses to delete it, so this is asked before anything moves: such a file cannot be opened for
 * writing.
 */
export async function assertFree(folder: string): Promise<void> {
  const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => (unlessMissing(error), []));
  for (const file of found.filter((one) => one.isFile())) {
    await retryWhileHeld(async () => (await open(path.join(file.parentPath, file.name), 'r+')).close()).catch(unlessMissing).catch(orInUse);
  }
}

/** Gone at once under its name, so that half of it never counts as there; then deleted. */
export async function away(folder: string): Promise<void> {
  const leaving = leavingFrom(folder);
  await clear(leaving);
  await assertFree(folder);
  await renameWithRetry(folder, leaving).catch(unlessMissing).catch(orInUse);
  await clear(leaving);
}

/** What a crash left while a folder with this name came or went, and the folder above it where nothing else is in it. */
export async function sweep(folder: string): Promise<void> {
  await clear(comingTo(folder));
  await sweepLeaving(folder);
}

/** Only what was on its way out: what was coming may still be of use. */
export async function sweepLeaving(folder: string): Promise<void> {
  const above = path.dirname(folder);
  await Promise.all([leavingFrom(folder), leavingFrom(above)].map(clear));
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

  /** Throws `InUse` while another Drey speaks. */
  assertProgramFree(): Promise<void> {
    return assertFree(this.programFolder);
  }

  async removeProgram(): Promise<void> {
    await away(path.join(this.root, 'program'));
  }

  /** Whether any language is left, whatever its version, beside this one. */
  async holdsLanguages(beside?: SpokenLanguage): Promise<boolean> {
    const names = await readdir(this.root).catch((): string[] => []);
    return LANGUAGES.some((language) => language !== beside && names.includes(this.list.languages[language].folder));
  }
}
