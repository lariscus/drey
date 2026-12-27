/**
 * The recognition Drey installs: loads its two archives, checks them, takes the listed files out, puts them in place and
 * starts the program once to see that it runs. What an installation left behind is read from the disk, so one that was
 * stopped by closing Drey goes on like one that was stopped by hand.
 */
import { mkdir, statfs } from 'node:fs/promises';
import path from 'node:path';
import type { ListeningSetup } from '../../shared/listening';
import type { InstallEnd, InstallFault } from '../../shared/voice-setup';
import { hashOf, LoadError, sizeOf, type FileLoader } from '../file-loader';
import { faultOf, NoRoom, ofProgram, Refused, SPARE, type ProgramFault } from '../install-faults';
import { OneDrey } from '../one-drey';
import type { UnpackTask } from '../unpack/unpack-thread';
import { bytesOf } from '../voice-list';
import { away, drop, make, sweep } from '../voice-places';
import type { ListedArchive, RecognitionList } from './recognition-list';

export interface RecognitionDeps {
  readonly list: RecognitionList;
  /** The folder of the voice on this computer. */
  readonly root: string;
  readonly loader: Pick<FileLoader, 'load'>;
  unpack(task: UnpackTask, wrote: (bytes: number) => void, signal: AbortSignal): Promise<void>;
  /** Whether the program starts with the model in `folder`. */
  starts(folder: string): Promise<boolean>;
  /** Ends the program and resolves when it is gone: Windows keeps the files of a program that runs. */
  halt(): Promise<void>;
  /** Told with every change, also of the bytes that are here. */
  changed(): void;
  /** Free bytes where the voice lies. */
  free?(folder: string): Promise<number>;
}

export type RecognitionState = Omit<ListeningSetup, 'language'>;

interface Work {
  readonly stop: AbortController;
  step: 'loading' | 'unpacking';
  have: number;
  total: number;
  ended: Promise<InstallEnd>;
}

const freeIn = async (folder: string): Promise<number> => {
  const { bavail, bsize } = await statfs(folder);
  return bavail * bsize;
};
/** Another program still has a file of the folder. */
const HELD: readonly unknown[] = ['EPERM', 'EBUSY', 'EACCES'];

export class Recognition {
  private work: Work | null = null;
  private fault: InstallFault | null = null;
  /** Whether the files of the program are the listed ones, looked at once in each run of Drey. */
  private checked: Promise<boolean> | null = null;
  private readonly above: string;
  private readonly one: OneDrey;

  constructor(private readonly deps: RecognitionDeps) {
    this.above = path.join(deps.root, 'listening');
    this.one = new OneDrey(this.above);
  }

  get working(): boolean {
    return this.work !== null;
  }

  async state(): Promise<RecognitionState> {
    const { work, fault } = this;
    const takes = bytesOf(this.entries());
    if (work !== null) {
      return { state: work.step, fault: null, have: work.have, total: work.total, takes };
    }
    const total = bytesOf(this.archives());
    if (await this.placed()) {
      return { state: 'installed', fault: ofProgram(fault) ? fault : null, have: 0, total, takes };
    }
    const have = await this.have();
    const why = ofProgram(fault) ? null : fault; // that was said of an installed one
    return { state: have > 0 || why !== null ? 'stopped' : 'none', fault: why, have, total, takes };
  }

  /** Where the files lie that may be started now, or why not. */
  async ready(): Promise<{ readonly folder: string } | { readonly fault: ProgramFault | null }> {
    if (!(await this.placed())) {
      return { fault: null };
    }
    this.checked ??= this.listed();
    if (!(await this.checked)) {
      this.refuse('exchanged');
      return { fault: { kind: 'exchanged' } };
    }
    return { folder: this.folder };
  }

  /** The program started: what was said of it before is no longer true. */
  started(): void {
    if (this.fault !== null) {
      this.fault = null;
      this.deps.changed();
    }
  }

  /** The program does not start any more, or is not the listed one and was not started. */
  refuse(kind: 'blocked' | 'exchanged'): void {
    this.checked = null;
    this.fault = { kind };
    this.deps.changed();
  }

  /** Loads and installs, also what an earlier try left. Another call meanwhile does nothing. `busy`: another Drey is at it. */
  async install(): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    const work: Work = { stop: new AbortController(), step: 'loading', have: 0, total: bytesOf(this.archives()), ended: Promise.resolve('ended') };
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
    return this.clear(() => drop(this.loading));
  }

  remove(): Promise<InstallEnd> {
    return this.clear(async () => {
      await this.deps.halt();
      await away(this.above);
      await drop(this.loading);
    });
  }

  private async clear(act: () => Promise<void>): Promise<InstallEnd> {
    if (this.work !== null) {
      return 'ended';
    }
    try {
      return await this.one.during<InstallEnd>(async () => {
        await act();
        this.fault = this.checked = null;
        return 'ended';
      });
    } catch (error) {
      if (HELD.includes((error as NodeJS.ErrnoException).code)) {
        return 'busy'; // another Drey listens with it
      }
      throw error;
    } finally {
      this.deps.changed();
    }
  }

  private async through(work: Work): Promise<InstallEnd> {
    const { signal } = work.stop;
    try {
      await sweep(this.folder);
      const placed = await this.placed();
      if (!placed || !(await this.listed())) {
        await this.room();
        await this.load(work, signal);
        await this.place(work, signal);
      }
      await this.start();
      return 'installed';
    } catch (error) {
      if (signal.aborted) {
        return 'ended';
      }
      const fault = await faultOf(error, this.deps.root, async () => ({ free: await this.free(), needed: await this.needed() }));
      if (fault === null) {
        throw error;
      }
      console.warn('[voice] the installation of the recognition ended:', error);
      this.fault = fault;
      return 'ended';
    }
  }

  private async load(work: Work, signal: AbortSignal): Promise<void> {
    let before = 0;
    for (const archive of this.archives()) {
      const done = before;
      await this.deps.loader.load(archive, this.part(archive), (bytes) => this.heard(work, done + bytes), signal);
      before += archive.bytes;
    }
  }

  /** Both archives are checked now: their listed files get their place, or none does. */
  private async place(work: Work, signal: AbortSignal): Promise<void> {
    Object.assign(work, { step: 'unpacking', total: bytesOf(this.entries()) });
    this.heard(work, 0);
    await this.deps.halt();
    await make(this.folder, async (folder) => {
      for (const archive of this.archives()) {
        await this.deps.unpack({ archive, from: this.part(archive), folder }, (bytes) => this.heard(work, work.have + bytes), signal).catch((error: NodeJS.ErrnoException) => {
          throw signal.aborted || error.code !== undefined ? error : new LoadError('wrong', archive, error.message);
        });
      }
      signal.throwIfAborted();
    });
    await drop(this.loading);
  }

  private async start(): Promise<void> {
    this.checked = null;
    const ready = await this.ready();
    if (!('folder' in ready)) {
      throw new Refused(ready.fault ?? { kind: 'missing' });
    }
    if (!(await this.deps.starts(ready.folder))) {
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
    return bytesOf(this.archives()) - (await this.have()) + bytesOf(this.entries()) + SPARE;
  }

  private free(): Promise<number> {
    return (this.deps.free ?? freeIn)(this.deps.root);
  }

  private async placed(): Promise<boolean> {
    const sizes = await Promise.all(this.entries().map(async ({ name, bytes }) => (await sizeOf(path.join(this.folder, name))) === bytes));
    return sizes.every(Boolean);
  }

  /** Before the program starts first in this run: another program could have put a file in its place. */
  private async listed(): Promise<boolean> {
    const right = await Promise.all(this.deps.list.program.entries.map(({ name, sha256 }) => hashOf(path.join(this.folder, name)).then((hash) => hash === sha256, () => false)));
    return right.every(Boolean);
  }

  private async have(): Promise<number> {
    const sizes = await Promise.all(this.archives().map(async (archive) => Math.min(archive.bytes, await sizeOf(this.part(archive)))));
    return sizes.reduce((sum, size) => sum + size, 0);
  }

  /** The small one first. */
  private archives(): readonly ListedArchive[] {
    return [this.deps.list.program, this.deps.list.model];
  }

  private entries(): ListedArchive['entries'] {
    return this.archives().flatMap(({ entries }) => entries);
  }

  private get folder(): string {
    return path.join(this.above, this.deps.list.version);
  }

  private get loading(): string {
    return path.join(this.deps.root, 'loading', 'listening');
  }

  private part(archive: ListedArchive): string {
    return path.join(this.loading, `${archive.sha256}.part`);
  }
}
