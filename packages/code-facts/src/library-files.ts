import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const slashed = (file: string): string => file.replaceAll('\\', '/');

/** The TypeScript that ships with this program: the files below its folder, and nothing else of the disk. */
export class LibraryFiles {
  readonly root: string;

  constructor(folder: string) {
    this.root = slashed(path.resolve(folder));
  }

  isFile(file: string): boolean {
    try {
      return this.covers(file) && statSync(file, { throwIfNoEntry: false })?.isFile() === true;
    } catch {
      return false;
    }
  }

  read(file: string): string | undefined {
    try {
      return this.covers(file) ? readFileSync(file, 'utf8') : undefined;
    } catch {
      return undefined;
    }
  }

  private covers(file: string): boolean {
    return slashed(path.resolve(file)).toLowerCase().startsWith(`${this.root.toLowerCase()}/`);
  }
}
