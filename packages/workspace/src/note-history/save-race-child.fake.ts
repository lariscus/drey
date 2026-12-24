/**
 * The second process of `save-race.spec.ts`: one guarded note write with the
 * real lock, history and writer, as Drey Service makes a phone's save. `hold`
 * stops inside the lock (after the check and the version, before the
 * replacement) until the parent creates `<signals>/go`; `plain` says
 * `<signals>/started` and saves. Prints the outcome as one JSON line.
 */
import { existsSync, promises as fsp, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { GuardedNoteWriter } from './guarded-note-writer';
import { NoteHistoryStore } from './note-history-store';
import { NoteLocks } from './note-locks';

interface ChildArgs {
  readonly historyRoot: string;
  readonly vaultId: string;
  readonly relPath: string;
  readonly file: string;
  readonly text: string;
  readonly baseMtime: number;
  readonly mode: 'hold' | 'plain';
  readonly signals: string;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const replace = (file: string, text: string): Promise<void> => fsp.writeFile(file, text, 'utf8');

async function main(): Promise<void> {
  const args = JSON.parse(process.argv[2] ?? '{}') as ChildArgs;
  const locks = new NoteLocks(path.join(args.historyRoot, '.locks'));
  const history = new NoteHistoryStore({ root: args.historyRoot, limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), replace, locks });
  const held = async (file: string, text: string): Promise<void> => {
    writeFileSync(path.join(args.signals, 'holding'), '');
    while (!existsSync(path.join(args.signals, 'go'))) {
      await sleep(5);
    }
    await replace(file, text);
  };
  const writer = new GuardedNoteWriter({ locks, history, replace: args.mode === 'hold' ? held : replace });
  if (args.mode === 'plain') {
    writeFileSync(path.join(args.signals, 'started'), '');
  }
  const outcome = await writer.write({
    file: args.file,
    text: args.text,
    history: { vaultId: args.vaultId, relPath: args.relPath },
    origin: 'device',
    versionRequired: true,
    baseMtime: args.baseMtime,
  });
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
}

void main().catch((error: unknown) => {
  process.stdout.write(`${JSON.stringify({ kind: 'error', message: String(error) })}\n`);
  process.exitCode = 1;
});
