/** An in-memory `CompanionFiles` for the specs; `writes` counts the writes per path. */
import type { CompanionFiles } from './companion-files';

export class FakeCompanionFiles implements CompanionFiles {
  readonly texts = new Map<string, string>();
  readonly writes = new Map<string, number>();
  failNextWriteOf: string | null = null;

  read(path: string): Promise<string | null> {
    return Promise.resolve(this.texts.get(path) ?? null);
  }

  async write(path: string, text: string): Promise<void> {
    await Promise.resolve();
    if (this.failNextWriteOf === path) {
      this.failNextWriteOf = null;
      throw new Error(`disk full: ${path}`);
    }
    this.texts.set(path, text);
    this.writes.set(path, (this.writes.get(path) ?? 0) + 1);
  }
}
