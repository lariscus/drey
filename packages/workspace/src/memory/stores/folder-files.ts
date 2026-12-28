import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { atomicReplace, errorCode } from '../../atomic-note-write';
import { MemoryRefused, type MemoryFiles } from './memory-store';

/** Files on disk. One that is not UTF-8 is not read, so it is never written back with letters lost. */
export class FolderFiles implements MemoryFiles {
  constructor(readonly folder: string) {}

  async read(name: string): Promise<string | null> {
    try {
      const bytes = await fsp.readFile(path.join(this.folder, name));
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return null;
      }
      const why = error instanceof TypeError ? 'it is not UTF-8 text' : String(error);
      throw new MemoryRefused('unreadable', `${path.join(this.folder, name)} cannot be read: ${why}`);
    }
  }

  async names(sub = ''): Promise<readonly string[]> {
    try {
      const entries = await fsp.readdir(path.join(this.folder, sub), { withFileTypes: true });
      return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async write(name: string, text: string): Promise<void> {
    const file = path.join(this.folder, name);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await atomicReplace(file, text);
  }

  async remove(name: string): Promise<void> {
    await fsp.rm(path.join(this.folder, name), { force: true });
  }
}
