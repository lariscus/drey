/**
 * The command `architecture-check` as one file (`scripts/bundle-architecture-check.mjs`), with the folder `typescript/`
 * beside it. The file is the reader of code as well: it starts itself again for that, with the rights of the reader.
 */
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the program itself is not in the barrel of its package, which only starts it
import { runCodeFacts } from '../../code-facts/src/run-code-facts';
import { runCheck } from './run-check';

// Windows looks for a program in the current folder first, and that one can be the repository that is checked.
process.env['NoDefaultCurrentDirectoryInExePath'] = '1';

const args = process.argv.slice(2);

if (args[0] === 'read' || args[0] === 'compare') {
  void runCodeFacts(args);
} else {
  const stopping = new AbortController();
  process.once('SIGINT', () => stopping.abort()).once('SIGTERM', () => stopping.abort());
  process.stdout.on('error', () => undefined); // whoever listened has gone; the exit code still says it
  void runCheck(args, { script: __filename, typescript: path.join(__dirname, 'typescript'), reads: [] }, stopping.signal).then(({ code, text }) => {
    process.exitCode = code;
    process.stdout.write(text);
  });
}
