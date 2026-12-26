/**
 * Where the voice lies on this computer: a folder of the machine and not of the roaming profile, as it is large. A
 * language counts as installed when its folder has its final name; it is filled under another one.
 */
import { mkdir, readdir, rm } from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import { renameWithRetry } from '../../../shared/node/held-files';
import type { SpokenLanguage } from '../shared/spoken-words';
import type { ListedFile, VoiceList } from './voice-list';

/** `build/installer.nsh` names the Windows folder too, to remove it with Drey. */
export function voiceRoot(env: NodeJS.ProcessEnv, platform: string = process.platform, home: string = os.homedir()): string {
  return platform === 'win32'
    ? path.join(env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'), 'Drey', 'voice')
    : path.join(env['XDG_DATA_HOME'] || path.join(home, '.local', 'share'), 'drey', 'voice');
}

/** Gone at once under its name, so that half of it never counts as there; then deleted. */
async function away(folder: string): Promise<void> {
  const leaving = `${folder}.leaving`;
  await rm(leaving, { recursive: true, force: true, maxRetries: 5 });
  await renameWithRetry(folder, leaving).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  });
  await rm(leaving, { recursive: true, force: true, maxRetries: 5 });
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

  /** Fills a folder under another name; it has its own when `fill` is through. */
  async make(folder: string, fill: (folder: string) => Promise<void>): Promise<void> {
    const coming = `${folder}.coming`;
    await rm(coming, { recursive: true, force: true, maxRetries: 5 });
    await mkdir(coming, { recursive: true });
    await fill(coming);
    await away(folder);
    await renameWithRetry(coming, folder);
  }

  async discard(language: SpokenLanguage): Promise<void> {
    await rm(this.loading(language), { recursive: true, force: true, maxRetries: 5 });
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
