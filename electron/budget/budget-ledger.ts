import * as path from 'node:path';
import { corruptPathFor, retryWhileHeld } from '../safe-file';
import { hasDamagedLine, KEY_FINGERPRINT, linesKept, parseSpendLines, spendLineText, spentIn, type SpendLine } from '../../shared/budget';

/** The file system as the ledger needs it; the specs hand an in-memory one. */
export interface LedgerFiles {
  /** The file's text; rejects when it is missing (`ENOENT`) or cannot be read. */
  readFile(file: string): Promise<string>;
  /** Writes the whole file, creating its folder (atomic in the app). */
  writeFile(file: string, text: string): Promise<void>;
}

/**
 * req-871: what was spent on each API key, one file per key — `<root>/<fingerprint>.jsonl`, the
 * format of `shared/budget/budget.ts`. Writes run one after another, so two reports never lose each other. Never
 * throws: a report that cannot be written is a log line, a file that cannot be read is no spend. Such a file is not
 * written over either, and a file with damaged lines is copied before a write drops them.
 */
export class BudgetLedger {
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly files: LedgerFiles,
    private readonly log: (message: string) => void,
  ) {}

  /** Records a line; true when the ledger changed (a report the ledger already holds as it is writes nothing). */
  add(key: string, line: SpendLine): Promise<boolean> {
    if (!KEY_FINGERPRINT.test(key)) {
      return Promise.resolve(false);
    }
    const done = this.queue.then(async () => {
      try {
        const text = await this.textOf(key);
        const lines = parseSpendLines(text);
        const held = lines.find((old) => old.ref === line.ref);
        if (held !== undefined && held.costUsd === line.costUsd && held.at.slice(0, 7) === line.at.slice(0, 7)) {
          return false;
        }
        if (hasDamagedLine(text)) {
          await this.files.writeFile(corruptPathFor(this.fileOf(key)), text);
          this.log(`budget ledger ${key}: damaged lines, the file was copied before they are dropped`);
        }
        await this.files.writeFile(this.fileOf(key), linesKept(lines, line).map(spendLineText).join(''));
        return true;
      } catch (error) {
        this.log(`budget ledger ${key}: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      }
    });
    this.queue = done.then(() => undefined);
    return done;
  }

  async spent(key: string, month: string): Promise<number> {
    await this.queue;
    return KEY_FINGERPRINT.test(key) ? spentIn(parseSpendLines(await this.textOf(key).catch(() => '')), month) : 0;
  }

  /** The ledger's text, '' when there is none yet; throws when it is there but cannot be read. */
  private textOf(key: string): Promise<string> {
    return retryWhileHeld(() => this.files.readFile(this.fileOf(key))).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return '';
      }
      throw error;
    });
  }

  private fileOf(key: string): string {
    return path.join(this.root, `${key}.jsonl`);
  }
}
