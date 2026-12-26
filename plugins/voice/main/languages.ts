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
import { hashOf, LoadError, sizeOf, type FileLoader } from './file-loader';
import { unpackProgram } from './program-file';
import { bytesOf, type ListedFile, type VoiceList } from './voice-list';
import type { VoicePlaces } from './voice-places';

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

/** A little more than the files, for what the disk needs beside them. */
const SPARE = 3_000_000;
const NO_SPACE: readonly unknown[] = ['ENOSPC', 'EDQUOT'];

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

  constructor(private readonly deps: LanguagesDeps) {}

  async state(language: SpokenLanguage): Promise<LanguageState> {
    const { work } = this;
    if (work?.language === language) {
      return this.told(language, 'loading', work.files, work.have, null);
    }
    const files = await this.missing(language, work !== null);
    const fault = this.faults.get(language) ?? null;
    if (files.length === 0) {
      return this.told(language, 'installed', files, 0, fault);
    }
    if (await this.placed(language)) {
      return this.told(language, 'installed', files, 0, { kind: 'blocked' }); // the program is gone
    }
    const have = await this.have(language, files);
    const why = fault?.kind === 'blocked' ? null : fault; // that was said of an installed one
    return this.told(language, have > 0 || why !== null ? 'stopped' : 'none', files, have, why);
  }

  /** What reads an answer; null while the language is not there or its program was refused. */
  async files(language: SpokenLanguage): Promise<{ readonly program: string; readonly folder: string } | null> {
    if (this.faults.get(language)?.kind === 'blocked' || (await this.missing(language)).length > 0) {
      return null;
    }
    return { program: this.deps.places.program, folder: this.deps.places.language(language) };
  }

  /** Before the program starts first in this run: another program could have put a file in its place. */
  async trusted(): Promise<boolean> {
    this.checked ??= hashOf(this.deps.places.program).then((sha256) => sha256 === this.deps.list.program.sha256, () => false);
    const right = await this.checked;
    if (!right) {
      this.refuse();
    }
    return right;
  }

  /** The program was not started: a sentence failed, or it is not the listed one. */
  refuse(): void {
    this.checked = null;
    LANGUAGES.forEach((language) => this.faults.set(language, { kind: 'blocked' }));
    this.deps.changed();
  }

  /** Loads and installs, also what an earlier try left. One language at a time; another call meanwhile does nothing. */
  async install(language: SpokenLanguage): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    const work: Work = { language, stop: new AbortController(), files: [], have: 0, ended: Promise.resolve('ended') };
    this.work = work;
    this.faults.delete(language);
    work.ended = this.through(work).finally(() => {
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

  async discard(language: SpokenLanguage): Promise<void> {
    if (this.work?.language !== language) {
      this.faults.delete(language);
      await this.deps.places.discard(language);
      await this.dropUnusedProgram();
      this.deps.changed();
    }
  }

  /** The caller has ended every sentence before. The program goes with the last language. */
  async remove(language: SpokenLanguage): Promise<void> {
    if (this.work?.language === language) {
      return;
    }
    try {
      await this.deps.places.removeLanguage(language);
      this.faults.delete(language);
      await this.dropUnusedProgram();
    } finally {
      this.deps.changed();
    }
  }

  private async through(work: Work): Promise<InstallEnd> {
    const { signal } = work.stop;
    try {
      await this.dropWrongProgram();
      work.files = await this.missing(work.language);
      work.have = await this.have(work.language, work.files);
      this.deps.changed();
      await this.room(work);
      await this.load(work, signal);
      await this.place(work, signal);
      return 'installed';
    } catch (error) {
      if (signal.aborted) {
        return 'ended';
      }
      const fault = await this.faultOf(error, work);
      if (fault === null) {
        throw error;
      }
      console.warn('[voice] the installation ended:', error);
      this.faults.set(work.language, fault);
      return 'ended';
    }
  }

  private async dropUnusedProgram(): Promise<void> {
    if (this.work === null && !(await this.deps.places.holdsLanguages())) {
      this.checked = null;
      await this.deps.places.removeProgram();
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
    if (!(await this.trusted()) || !(await this.deps.starts(places.program, places.language(language)))) {
      throw new Refused('the program could not be started');
    }
    // What was said of the program before is no longer true for the other language either.
    [...this.faults].filter(([, fault]) => fault.kind === 'blocked').forEach(([other]) => this.faults.delete(other));
  }

  private async room({ files, have }: Work): Promise<void> {
    const { list, places, free = freeIn } = this.deps;
    await mkdir(places.root, { recursive: true });
    const needed = bytesOf(files) - have + (files.includes(list.program.archive) ? list.program.bytes : 0) + SPARE;
    const there = await free(places.root);
    if (there < needed) {
      throw new NoRoom(there, needed);
    }
  }

  private async faultOf(error: unknown, { language, files }: Work): Promise<InstallFault | null> {
    if (error instanceof LoadError) {
      return error.kind === 'wrong' ? { kind: 'wrong', file: error.file.kind } : { kind: 'unreachable', host: new URL(error.file.url).hostname };
    }
    if (error instanceof Refused) {
      return { kind: 'blocked' };
    }
    const drive = path.parse(this.deps.places.root).root.replace(/[:\\/]+$/, '');
    if (error instanceof NoRoom) {
      return { kind: 'space', drive, free: error.there, needed: error.needed };
    }
    if (NO_SPACE.includes((error as NodeJS.ErrnoException).code)) {
      const left = bytesOf(files) - (await this.have(language, files)) + SPARE;
      return { kind: 'space', drive, free: await (this.deps.free ?? freeIn)(this.deps.places.root), needed: left };
    }
    return null;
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

class Refused extends Error {}

class NoRoom extends Error {
  constructor(
    readonly there: number,
    readonly needed: number,
  ) {
    super(`${there} bytes are free, ${needed} are needed`);
  }
}
