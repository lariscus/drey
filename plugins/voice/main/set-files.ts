/** The files of an installation on the disk: which of them are in place, and how much of the others is loaded. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry } from '../../../shared/node/held-files';
import { hashOf, sizeOf } from '../../../shared/node/file-loader';
import type { ListedArchive, ListedFile } from './voice-list';
import { comingTo } from './voice-places';

/** What lies in one folder and goes with it. */
export interface ListedSet {
  /** The name of the folder. */
  readonly name: string;
  /** Raised with every change of its files. */
  readonly version: string;
  /** The first one holds the program. */
  readonly archives: readonly [ListedArchive, ...ListedArchive[]];
  /** Files that are put in place as they come. */
  readonly files: readonly ListedFile[];
}

type Placed = Pick<ListedFile, 'name' | 'bytes' | 'sha256'>;

export class SetFiles {
  /** The folder above that of the version. */
  readonly above: string;
  /** Where the downloads lie until all of them are checked. */
  readonly loading: string;

  constructor(
    private readonly set: ListedSet,
    root: string,
  ) {
    this.above = path.join(root, set.name);
    this.loading = path.join(root, 'loading', set.name);
  }

  get folder(): string {
    return path.join(this.above, this.set.version);
  }

  /** What is downloaded, in this order. */
  get loads(): readonly ListedFile[] {
    return [...this.set.archives, ...this.set.files];
  }

  /** What comes out of the archives. */
  get entries(): ListedArchive['entries'] {
    return this.set.archives.flatMap(({ entries }) => entries);
  }

  get all(): readonly Placed[] {
    return [...this.entries, ...this.set.files];
  }

  part(file: ListedFile): string {
    return path.join(this.loading, `${file.sha256}.part`);
  }

  placed(): Promise<boolean> {
    return this.lie(this.all);
  }

  /** The files that come as they are lie there, and something of the program does not. */
  async lacksProgram(): Promise<boolean> {
    return this.set.files.length > 0 && (await this.lie(this.set.files)) && !(await this.placed());
  }

  /** Whether the files of the program are the listed ones: another program could have put a file in their place. */
  async listed(): Promise<boolean> {
    const right = await Promise.all(this.set.archives[0].entries.map((entry) => this.isListed(entry)));
    return right.every(Boolean);
  }

  async have(): Promise<number> {
    const sizes = await Promise.all(this.loads.map(async (file) => ((await this.mayStand(file)) || (await this.left(file)) ? file.bytes : Math.min(file.bytes, await sizeOf(this.part(file))))));
    return sizes.reduce((sum, size) => sum + size, 0);
  }

  /** Whether the files that come as they are are the listed ones. That takes seconds for gigabytes. */
  async stand(): Promise<boolean> {
    const right = await Promise.all(this.set.files.map((file) => this.isListed(file)));
    return right.every(Boolean);
  }

  /** Whether a file is still right where it is, such as the model of a program that was exchanged. */
  async stands(file: ListedFile): Promise<boolean> {
    return (await this.mayStand(file)) && !(await this.loaded(file)) && (await this.isListed(file));
  }

  /** The files that come as they are, each checked before: from the downloads, or from where they stand. */
  async moveInto(folder: string): Promise<void> {
    for (const file of this.set.files) {
      await renameWithRetry((await this.loaded(file)) ? this.part(file) : path.join(this.folder, file.name), path.join(folder, file.name));
    }
  }

  /** A crash can have left them where a folder was being filled: gigabytes are not loaded twice. */
  async rescue(): Promise<void> {
    for (const file of this.set.files) {
      if ((await this.left(file)) && !(await this.loaded(file))) {
        await mkdir(this.loading, { recursive: true });
        await renameWithRetry(this.coming(file), this.part(file));
      }
    }
  }

  private coming(file: ListedFile): string {
    return path.join(comingTo(this.folder), file.name);
  }

  /** A crash left it, whole, where a folder was being filled. */
  private async left(file: ListedFile): Promise<boolean> {
    return this.set.files.includes(file) && (await sizeOf(this.coming(file))) === file.bytes;
  }

  private async mayStand(file: ListedFile): Promise<boolean> {
    return this.set.files.includes(file) && (await this.lies(file));
  }

  private async loaded(file: ListedFile): Promise<boolean> {
    return (await sizeOf(this.part(file))) === file.bytes;
  }

  private async lie(files: readonly Placed[]): Promise<boolean> {
    const there = await Promise.all(files.map((file) => this.lies(file)));
    return there.every(Boolean);
  }

  private async lies({ name, bytes }: Placed): Promise<boolean> {
    return (await sizeOf(path.join(this.folder, name))) === bytes;
  }

  private isListed({ name, sha256 }: Placed): Promise<boolean> {
    return hashOf(path.join(this.folder, name)).then((hash) => hash === sha256, () => false);
  }
}
