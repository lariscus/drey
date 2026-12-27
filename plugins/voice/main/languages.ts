/**
 * The languages Drey installs: loads the listed files, checks them, puts them in place and starts the program once to
 * see that it runs. One language at a time, for all windows together. What an installation left behind is read from the
 * disk, so one that was stopped by closing Drey goes on like one that was stopped by hand.
 */
import { mkdir, statfs } from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry } from '../../../shared/node/held-files';
import type { SpokenLanguage } from '../shared/spoken-words';
import { LANGUAGES, type InstallEnd, type InstallFault, type LanguageState } from '../shared/voice-setup';
import { hashOf, LoadError, sizeOf, type FileLoader } from '../../../shared/node/file-loader';
import { faultOf, NoRoom, ofProgram, Refused, SPARE } from './install-faults';
import { OneDrey } from './one-drey';
import { unpackProgram } from './program-file';
import { bytesOf, type ListedFile, type VoiceList } from './voice-list';
import { busyOr, InUse, type VoicePlaces } from './voice-places';

export interface LanguagesDeps {
  readonly list: VoiceList;
  readonly places: VoicePlaces;
  readonly loader: Pick<FileLoader, 'load'>;
  /** Whether the program starts, seen in the folder of a language. */
  starts(program: string, folder: string): Promise<boolean>;
  /** Told with every change, also of the bytes that are here. */
  changed(): void;
  /** Free bytes where the voice lies. */
  free?(folder: string): Promise<number>;
}

const freeIn = async (folder: string): Promise<number> => {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
};

interface Work {
  readonly language: SpokenLanguage;
  readonly stop: AbortController;
  files: readonly ListedFile[];
  have: number;
  ended: Promise<InstallEnd>;
}

export class Languages {
  private work: Work | null = null;
  private readonly faults = new Map<SpokenLanguage, InstallFault>();
  /** Whether the program is the listed one, looked at once in each run of Drey. */
  private checked: Promise<boolean> | null = null;

  private readonly one: OneDrey;

  constructor(private readonly deps: LanguagesDeps) {
    this.one = new OneDrey(deps.places.root);
  }

  get working(): boolean {
    return this.work !== null;
  }

  async state(language: SpokenLanguage): Promise<LanguageState> {
    const { work } = this;
    if (work?.language === language) {
      return this.told(language, 'loading', work.files, work.have, null);
    }
    const files = await this.missing(language, work !== null);
    const fault = this.faults.get(language) ?? null;
    const refused = ofProgram(fault);
    if (files.length === 0) {
      return this.told(language, 'installed', fault?.kind === 'exchanged' ? [this.deps.list.program.archive] : files, 0, refused ? fault : null);
    }
    const have = await this.have(language, files);
    if (await this.placed(language)) {
      const kind = (await sizeOf(this.deps.places.program)) === 0 ? 'missing' : 'exchanged';
      return this.told(language, 'installed', files, have, fault !== null && !refused ? fault : { kind });
    }
    const why = refused ? null : fault; // that was said of an installed one
    return this.told(language, have > 0 || why !== null ? 'stopped' : 'none', files, have, why);
  }

  /** What reads an answer; null while the language is not there or its program was refused. */
  async files(language: SpokenLanguage): Promise<{ readonly program: string; readonly folder: string } | null> {
    if (ofProgram(this.faults.get(language) ?? null) || (await this.missing(language)).length > 0) {
      return null;
    }
    return { program: this.deps.places.program, folder: this.deps.places.language(language) };
  }

  /** Before the program starts first in this run: another program could have put a file in its place. */
  async trusted(): Promise<boolean> {
    this.checked ??= hashOf(this.deps.places.program).then((sha256) => sha256 === this.deps.list.program.sha256, () => false);
    const right = await this.checked;
    if (!right) {
      this.refuse('exchanged');
    }
    return right;
  }

  /** The program does not start any more, or is not the listed one and was not started. */
  refuse(kind: 'blocked' | 'exchanged'): void {
    this.checked = null;
    LANGUAGES.forEach((language) => this.faults.set(language, { kind }));
    this.deps.changed();
  }

  /** Loads and installs, also what an earlier try left. One language at a time; another call meanwhile does nothing. `busy`: another Drey is at it. */
  async install(language: SpokenLanguage): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    const work: Work = { language, stop: new AbortController(), files: [], have: 0, ended: Promise.resolve('ended') };
    this.work = work;
    this.faults.delete(language);
    work.ended = this.one.during(() => this.through(work)).finally(() => {
      this.work = null;
      this.deps.changed();
    });
    return work.ended;
  }

  /** Ends the installation that runs; what is loaded stays. */
  async cancel(): Promise<void> {
    this.work?.stop.abort();
    await this.idle();
  }

  /** Resolves when no installation runs. */
  async idle(): Promise<void> {
    await this.work?.ended.catch(() => undefined);
  }

  discard(language: SpokenLanguage): Promise<InstallEnd> {
    return this.clear(language, () => this.deps.places.discard(language));
  }

  /** The caller has ended every sentence before. The program goes with the last language. */
  async remove(language: SpokenLanguage): Promise<InstallEnd> {
    const { places } = this.deps;
    return this.clear(language, async () => {
      if (this.work === null && !(await places.holdsLanguages(language))) {
        await places.assertProgramFree();
      }
      await places.removeLanguage(language);
    });
  }

  private async clear(language: SpokenLanguage, drop: () => Promise<void>): Promise<InstallEnd> {
    if (this.work?.language === language) {
      return 'ended';
    }
    try {
      return await this.one.during<InstallEnd>(async () => {
        await drop();
        this.faults.delete(language);
        await this.dropUnusedProgram();
        return 'ended';
      });
    } catch (error) {
      return busyOr(error);
    } finally {
      this.deps.changed();
    }
  }

  private async through(work: Work): Promise<InstallEnd> {
    const { signal } = work.stop;
    try {
      await this.deps.places.sweep();
      await this.dropWrongProgram();
      work.files = await this.missing(work.language);
      work.have = await this.have(work.language, work.files);
      this.deps.changed();
      await this.room(work);
      await this.load(work, signal);
      await this.place(work, signal);
      return 'installed';
    } catch (error) {
      if (signal.aborted || error instanceof InUse) {
        return signal.aborted ? 'ended' : 'busy';
      }
      const fault = await faultOf(error, this.deps.places.root, async () => ({ free: await this.free(), needed: bytesOf(work.files) - (await this.have(work.language, work.files)) + SPARE }));
      if (fault === null) {
        throw error;
      }
      console.warn('[voice] the installation ended:', error);
      this.faults.set(work.language, fault);
      return 'ended';
    }
  }

  private async dropUnusedProgram(): Promise<void> {
    if (this.work === null) {
      await this.deps.places.sweep();
      if (!(await this.deps.places.holdsLanguages())) {
        this.checked = null;
        await this.deps.places.removeProgram();
      }
    }
  }

  /** One that is there and not the listed one is loaded again. */
  private async dropWrongProgram(): Promise<void> {
    const { places, list } = this.deps;
    if ((await sizeOf(places.program)) > 0 && (await hashOf(places.program)) !== list.program.sha256) {
      await places.removeProgram();
    }
  }

  private async load({ language, files }: Work, signal: AbortSignal): Promise<void> {
    let before = 0;
    for (const file of files) {
      const done = before;
      await this.deps.loader.load(file, this.deps.places.part(language, file), (bytes) => this.heard(done + bytes), signal);
      before += file.bytes;
    }
  }

  private heard(have: number): void {
    if (this.work !== null) {
      this.work.have = have;
      this.deps.changed();
    }
  }

  /** Every file is checked now: they get their places, and the program starts for the first time. */
  private async place({ language, files }: Work, signal: AbortSignal): Promise<void> {
    const { places, list } = this.deps;
    const { archive } = list.program;
    if (files.includes(archive)) {
      await places.make(places.programFolder, async (folder) => {
        if (!(await unpackProgram(places.part(language, archive), list.program, path.join(folder, list.program.name)))) {
          throw new LoadError('wrong', archive, 'the archive does not hold the listed program');
        }
      });
    }
    signal.throwIfAborted();
    const own = files.filter((file) => file !== archive);
    if (own.length > 0) {
      await places.make(places.language(language), async (folder) => {
        for (const file of own) {
          await renameWithRetry(places.part(language, file), path.join(folder, file.name));
        }
      });
    }
    await places.discard(language);
    this.checked = null;
    if (!(await this.trusted())) {
      throw new Refused({ kind: 'exchanged' });
    }
    if (!(await this.deps.starts(places.program, places.language(language)))) {
      throw new Refused({ kind: 'blocked' });
    }
    // What was said of the program before is no longer true for the other language either.
    [...this.faults].filter(([, fault]) => ofProgram(fault)).forEach(([other]) => this.faults.delete(other));
  }

  private async room({ files, have }: Work): Promise<void> {
    const { list, places } = this.deps;
    await mkdir(places.root, { recursive: true });
    const needed = bytesOf(files) - have + (files.includes(list.program.archive) ? list.program.bytes : 0) + SPARE;
    const there = await this.free();
    if (there < needed) {
      throw new NoRoom(there, needed);
    }
  }

  private free(): Promise<number> {
    return (this.deps.free ?? freeIn)(this.deps.places.root);
  }

  private told(language: SpokenLanguage, state: LanguageState['state'], files: readonly ListedFile[], have: number, fault: InstallFault | null): LanguageState {
    const { list } = this.deps;
    return {
      state,
      fault,
      have,
      total: bytesOf(files),
      program: files.includes(list.program.archive) ? list.program.archive.bytes : 0,
      voices: list.languages[language].voices.length,
    };
  }

  private async placed(language: SpokenLanguage): Promise<boolean> {
    const { list, places } = this.deps;
    const sizes = await Promise.all(list.languages[language].files.map(async ({ name, bytes }) => (await sizeOf(path.join(places.language(language), name))) === bytes));
    return sizes.every(Boolean);
  }

  /** What has to be loaded, in this order: the program, the model, the voices. `coming`: another language brings the program. */
  private async missing(language: SpokenLanguage, coming = false): Promise<readonly ListedFile[]> {
    const { list, places } = this.deps;
    const program = coming || (await sizeOf(places.program)) === list.program.bytes ? [] : [list.program.archive];
    return (await this.placed(language)) ? program : [...program, ...list.languages[language].files];
  }

  private async have(language: SpokenLanguage, files: readonly ListedFile[]): Promise<number> {
    const sizes = await Promise.all(files.map(async (file) => Math.min(file.bytes, await sizeOf(this.deps.places.part(language, file)))));
    return sizes.reduce((sum, size) => sum + size, 0);
  }
}
