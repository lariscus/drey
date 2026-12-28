import { appendFileSync, closeSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { COMBINED_CAP } from './daily-log-files';

/**
 * `service-start.log`: what each service printed past its log, between the lines of its start and its end. What one
 * that died said is still there when the next one starts.
 */
export class StartLog {
  private readonly file: string;

  constructor(home: string) {
    this.file = path.join(home, 'service-start.log');
  }

  /** Runs `spawn` with the file as the program's output. */
  into<T>(spawn: (output: number) => T): T {
    this.shorten();
    const output = openSync(this.file, 'a');
    try {
      return spawn(output);
    } finally {
      closeSync(output);
    }
  }

  /** Never throws: the end of a service is told while nobody waits for it, and its home may be gone. */
  say(line: string): void {
    try {
      appendFileSync(this.file, `${new Date().toISOString()} ${line}\n`);
    } catch {
      // the line is lost
    }
  }

  private shorten(): void {
    if ((statSync(this.file, { throwIfNoEntry: false })?.size ?? 0) > COMBINED_CAP) {
      writeFileSync(this.file, readFileSync(this.file, 'utf8').slice(-COMBINED_CAP / 2));
    }
  }
}
