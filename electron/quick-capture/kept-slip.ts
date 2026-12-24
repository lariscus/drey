import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { atomicWriteFile, atomicWriteFileSync } from '../safe-file';

/**
 * What stands on the slip and is in no note yet: the text and the clipping. Both lie in a folder of the user data,
 * so they are there again after Escape, after a restart and after a crash. As plain files, like the unsaved text of
 * the editor's tabs (`SessionBackupStore`). Writes run one after another and only the newest state is written.
 */
export class KeptSlip {
  private readonly textFile: string;
  private readonly clippingFile: string;
  private now: { readonly text: string; readonly clipping: Buffer | null };
  private onDisk: { readonly text: string; readonly clipping: Buffer | null };
  private writing: Promise<void> | null = null;

  constructor(private readonly dir: string) {
    this.textFile = path.join(dir, 'text.txt');
    this.clippingFile = path.join(dir, 'clipping.png');
    this.now = { text: readIfThere(this.textFile)?.toString('utf8') ?? '', clipping: readIfThere(this.clippingFile) };
    this.onDisk = this.now;
  }

  get text(): string {
    return this.now.text;
  }

  get clipping(): Buffer | null {
    return this.now.clipping;
  }

  setText(text: string): void {
    this.change({ ...this.now, text });
  }

  setClipping(clipping: Buffer | null): void {
    this.change({ ...this.now, clipping });
  }

  /** The entry is in the note: the next slip is empty. */
  clear(): void {
    this.change({ text: '', clipping: null });
  }

  /** Resolves once everything asked for so far is on disk, or could not be written. */
  idle(): Promise<void> {
    return this.writing ?? Promise.resolve();
  }

  /** Writes at once what still waits. Only for the end of the process: it blocks. */
  finishWrites(): void {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      if (this.now.text !== this.onDisk.text) {
        atomicWriteFileSync(this.textFile, this.now.text);
      }
      if (this.now.clipping !== this.onDisk.clipping) {
        fs.rmSync(this.clippingFile, { force: true });
        if (this.now.clipping !== null) {
          fs.writeFileSync(this.clippingFile, this.now.clipping);
        }
      }
    } catch {
      // Nobody is left to tell.
    }
  }

  private change(next: { readonly text: string; readonly clipping: Buffer | null }): void {
    this.now = next;
    this.writing ??= this.write().finally(() => (this.writing = null));
  }

  private async write(): Promise<void> {
    while (this.now !== this.onDisk) {
      const wanted = this.now;
      try {
        await fsp.mkdir(this.dir, { recursive: true });
        await put(this.textFile, wanted.text === '' ? null : wanted.text);
        if (wanted.clipping !== this.onDisk.clipping) {
          await put(this.clippingFile, wanted.clipping);
        }
      } catch (error) {
        // The slip still holds it, and the next change tries again.
        console.warn(`Quick capture: the slip could not be kept: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      this.onDisk = wanted;
    }
  }
}

async function put(file: string, content: string | Buffer | null): Promise<void> {
  await (content === null ? fsp.rm(file, { force: true }) : atomicWriteFile(file, content));
}

function readIfThere(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}
