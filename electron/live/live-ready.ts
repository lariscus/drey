import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * The health signal of a build the live launcher started (req-1012): once the renderer said it is ready
 * (the window is shown) and the plugin activation round is through, `<live home>/ready/<build>.json` is written with
 * this process's pid, the plugins that failed and where the user data lives. The launcher waits for it; without a
 * live home nothing is written. The window's fail-open timers do not count as ready.
 *
 * The moment the window shows, `ready/<build>.shown.json` ({ pid, at }) is written first: a trial that is slow after
 * that is a Drey he may already type in, and the launcher never kills it (ADR-0140 §3).
 */
export interface LiveReadyTarget {
  readonly home: string;
  readonly build: string;
}

export interface LiveReadyMarker {
  readonly build: string;
  readonly pid: number;
  readonly at: string;
  readonly failedPlugins: readonly string[];
  readonly userData: string;
}

export type WriteFile = (file: string, text: string) => void;

const writeAtomically: WriteFile = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
};

export class LiveReady {
  private readonly failed: string[] = [];
  private activated = false;
  private shown = false;
  private written = false;

  constructor(
    private readonly target: LiveReadyTarget | null,
    private readonly userData: () => string,
    private readonly write: WriteFile = writeAtomically,
  ) {}

  pluginActivated(id: string, ok: boolean): void {
    if (!ok && !this.failed.includes(id)) {
      this.failed.push(id);
    }
  }

  activationDone(): void {
    this.activated = true;
    this.maybeWrite();
  }

  rendererReady(): void {
    if (!this.shown && this.target !== null) {
      this.writeMarker(`${this.target.build}.shown.json`, { pid: process.pid, at: new Date().toISOString() });
    }
    this.shown = true;
    this.maybeWrite();
  }

  private writeMarker(name: string, value: object): void {
    if (this.target === null) {
      return;
    }
    try {
      this.write(path.join(this.target.home, 'ready', name), `${JSON.stringify(value, null, 2)}\n`);
    } catch {
      // the launcher's wait runs out and says so
    }
  }

  private maybeWrite(): void {
    if (this.target === null || this.written || !this.activated || !this.shown) {
      return;
    }
    this.written = true;
    const marker: LiveReadyMarker = { build: this.target.build, pid: process.pid, at: new Date().toISOString(), failedPlugins: [...this.failed], userData: this.userData() };
    this.writeMarker(`${this.target.build}.json`, marker);
  }
}
