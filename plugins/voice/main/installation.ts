/**
 * What Drey installs as a whole: loads the listed archives and files, checks them, takes the listed files out, puts all
 * of it in place and starts the program once to see that it runs. What an installation left behind is read from the
 * disk, so one that was stopped by closing Drey goes on like one that was stopped by hand.
 */
import { mkdir, statfs } from 'node:fs/promises';
import type { InstallEnd, InstallFault, InstallState } from '../shared/voice-setup';
import { LoadError, type FileLoader } from '../../../shared/node/file-loader';
import { faultOf, NoRoom, ofProgram, Refused, SPARE, type ProgramFault } from './install-faults';
import { OneDrey } from './one-drey';
import { SetFiles, type ListedSet } from './set-files';
import type { UnpackTask } from './unpack/unpack-thread';
import { bytesOf } from './voice-list';
import { assertFree, away, busyOr, drop, InUse, make, sweep, sweepLeaving } from './voice-places';

export interface InstallationDeps {
  readonly set: ListedSet;
  /** The folder of the voice on this computer. */
  readonly root: string;
  readonly loader: Pick<FileLoader, 'load'>;
  unpack(task: UnpackTask, wrote: (bytes: number) => void, signal: AbortSignal): Promise<void>;
  /** Whether the program starts with the model in `folder`. */
  starts(folder: string, signal: AbortSignal): Promise<boolean>;
  /** Ends the program and resolves when it is gone: Windows keeps the files of a program that runs. */
  halt(): Promise<void>;
  /** Told with every change, also of the bytes that are here. */
  changed(): void;
  /** Free bytes where the voice lies. */
  free?(folder: string): Promise<number>;
}

interface Work {
  readonly stop: AbortController;
  step: 'loading' | 'unpacking' | 'testing';
  have: number;
  total: number;
  ended: Promise<InstallEnd>;
}

const freeIn = async (folder: string): Promise<number> => {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
};

export class Installation {
  private work: Work | null = null;
  /** Why the last installation did not end. */
  private fault: InstallFault | null = null;
  /** What is wrong with the program in its place, until another one is there or it starts. */
  private broken: ProgramFault | null = null;
  /** Whether the files of the program are the listed ones, looked at once in each run of Drey. */
  private checked: Promise<boolean> | null = null;
  private readonly files: SetFiles;
  private readonly one: OneDrey;

  constructor(private readonly deps: InstallationDeps) {
    this.files = new SetFiles(deps.set, deps.root);
    this.one = new OneDrey(this.files.above);
  }

  get working(): boolean {
    return this.work !== null;
  }

  /** The program is started for the first time now. */
  get testing(): boolean {
    return this.work?.step === 'testing';
  }

  async state(): Promise<InstallState> {
    const { work, fault, broken } = this;
    const takes = bytesOf(this.files.all);
    if (work !== null) {
      return { state: work.step, fault: null, have: work.have, total: work.total, takes };
    }
    const total = bytesOf(this.files.loads);
    if (await this.files.placed()) {
      return { state: 'installed', fault: fault ?? broken, have: 0, total, takes };
    }
    const have = await this.files.have();
    if (await this.files.lacksProgram()) {
      return { state: 'installed', fault: fault ?? { kind: 'missing' }, have, total, takes };
    }
    return { state: have > 0 || fault !== null ? 'stopped' : 'none', fault, have, total, takes };
  }

  /** Where the files lie, also before they are there. */
  get folder(): string {
    return this.files.folder;
  }

  /** Where the files lie that may be started now, or why not. */
  async ready(): Promise<{ readonly folder: string } | { readonly fault: ProgramFault | null }> {
    if (!(await this.files.placed())) {
      return { fault: null };
    }
    this.checked ??= this.files.listed();
    if (!(await this.checked)) {
      this.refuse('exchanged');
      return { fault: { kind: 'exchanged' } };
    }
    return { folder: this.files.folder };
  }

  /** The program started: what was said of it before is no longer true. */
  started(): void {
    if (this.fault !== null || this.broken !== null) {
      this.fault = this.broken = null;
      this.deps.changed();
    }
  }

  /** The program does not start any more, or is not the listed one and was not started. */
  refuse(kind: 'blocked' | 'exchanged'): void {
    this.checked = null;
    this.broken = { kind };
    this.deps.changed();
  }

  /** Loads and installs, also what an earlier try left. Another call meanwhile does nothing. `busy`: another Drey is at it. */
  async install(): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    const work: Work = { stop: new AbortController(), step: 'loading', have: 0, total: bytesOf(this.files.loads), ended: Promise.resolve('ended') };
    this.work = work;
    this.fault = null;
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

  discard(): Promise<InstallEnd> {
    return this.clear(async () => {
      await drop(this.files.loading);
      await sweep(this.files.folder);
    });
  }

  /** Deletes what a crash left of a removed one: nobody would see those gigabytes. Never rejects. */
  async tidy(): Promise<void> {
    await this.one.during(() => sweepLeaving(this.files.folder)).catch((error: unknown) => console.warn('[voice] what was removed is still there:', this.deps.set.name, error));
  }

  remove(): Promise<InstallEnd> {
    return this.clear(async () => {
      await this.deps.halt();
      await away(this.files.above);
      await drop(this.files.loading);
    });
  }

  private async clear(act: () => Promise<void>): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    try {
      return await this.one.during<InstallEnd>(async () => {
        await act();
        this.fault = this.broken = this.checked = null;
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
      await this.files.rescue();
      await sweep(this.files.folder);
      this.heard(work, await this.files.have());
      const doubted = this.broken?.kind === 'blocked'; // it did not start with these files
      const placed = await this.files.placed();
      if (!placed || !(await this.files.listed()) || (doubted && !(await this.files.stand()))) {
        await this.room();
        await this.load(work, signal);
        await this.place(work, signal);
        this.broken = null;
      }
      signal.throwIfAborted();
      Object.assign(work, { step: 'testing', have: work.total });
      this.deps.changed();
      await this.start(signal);
      this.broken = null;
      return 'installed';
    } catch (error) {
      if (signal.aborted || error instanceof InUse) {
        return signal.aborted ? 'ended' : 'busy';
      }
      const fault = await faultOf(error, this.deps.root, async () => ({ free: await this.free(), needed: await this.needed() }));
      if (fault === null) {
        throw error;
      }
      console.warn('[voice] the installation ended:', this.deps.set.name, error);
      if (ofProgram(fault)) {
        this.broken = fault;
      } else {
        this.fault = fault;
      }
      return 'ended';
    }
  }

  private async load(work: Work, signal: AbortSignal): Promise<void> {
    const lacking = [];
    for (const file of this.files.loads) {
      if (!(await this.files.stands(file))) {
        lacking.push(file);
      }
    }
    let before = work.total - bytesOf(lacking);
    for (const file of lacking) {
      const done = before;
      await this.deps.loader.load(file, this.files.part(file), (bytes) => this.heard(work, done + bytes), signal);
      before += file.bytes;
    }
  }

  /** Every download is checked now: all of it gets its place, or nothing does. */
  private async place(work: Work, signal: AbortSignal): Promise<void> {
    const { set } = this.deps;
    Object.assign(work, { step: 'unpacking', total: bytesOf(this.files.entries) });
    this.heard(work, 0);
    await this.deps.halt();
    await assertFree(this.files.folder);
    await make(this.files.folder, async (folder) => {
      for (const archive of set.archives) {
        await this.deps.unpack({ archive, from: this.files.part(archive), folder }, (bytes) => this.heard(work, work.have + bytes), signal).catch((error: NodeJS.ErrnoException) => {
          throw signal.aborted || error.code !== undefined ? error : new LoadError('wrong', archive, error.message);
        });
      }
      signal.throwIfAborted();
      // Moved last, as a download of gigabytes must not go with an archive that is wrong.
      await this.files.moveInto(folder);
    });
    await drop(this.files.loading);
  }

  private async start(signal: AbortSignal): Promise<void> {
    this.checked = null;
    const ready = await this.ready();
    if (!('folder' in ready)) {
      throw new Refused(ready.fault ?? { kind: 'missing' });
    }
    if (!(await this.deps.starts(ready.folder, signal))) {
      throw new Refused({ kind: 'blocked' });
    }
  }

  private heard(work: Work, have: number): void {
    work.have = have;
    this.deps.changed();
  }

  private async room(): Promise<void> {
    await mkdir(this.deps.root, { recursive: true });
    const [there, needed] = [await this.free(), await this.needed()];
    if (there < needed) {
      throw new NoRoom(there, needed);
    }
  }

  /** What is still to load, and the unpacked files beside it for as long as they get their place. */
  private async needed(): Promise<number> {
    return bytesOf(this.files.loads) - (await this.files.have()) + bytesOf(this.files.entries) + SPARE;
  }

  private free(): Promise<number> {
    return (this.deps.free ?? freeIn)(this.deps.root);
  }
}
