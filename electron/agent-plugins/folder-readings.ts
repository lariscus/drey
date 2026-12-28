import { deepEqual } from '../../shared/deep-equal';

/** What each folder held when it was read last. Nobody waits for a folder: one on a share that is gone may take minutes to answer. */
export class FolderReadings<T> {
  private readonly known = new Map<string, T>();
  private readonly running = new Map<string, Promise<void>>();

  /** `news`: a folder holds something else than was known. */
  constructor(private readonly read: (folder: string) => Promise<T>, private readonly news: () => void) {}

  /** Null: it has not answered yet. */
  of(folder: string): T | null {
    return this.known.get(folder) ?? null;
  }

  /** What was read elsewhere; a reading that began before no longer counts. */
  put(folder: string, reading: T): void {
    this.running.delete(folder);
    this.known.set(folder, reading);
  }

  /** Reads the folder again, once at a time. */
  refresh(folder: string): void {
    if (this.running.has(folder)) {
      return;
    }
    const run: Promise<void> = this.read(folder).then((reading) => {
      if (this.running.get(folder) !== run) {
        return;
      }
      const other = !deepEqual(reading, this.known.get(folder));
      this.put(folder, reading);
      if (other) {
        this.news();
      }
    });
    this.running.set(folder, run);
  }

  /** Resolves when no folder is being read. */
  async idle(): Promise<void> {
    await Promise.all(this.running.values());
  }
}
