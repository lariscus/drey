/** The entry of `use-drey.mjs`, the one file a consumer keeps in its repository. */
import { useDrey } from './command.mjs';
import { Refusal } from './kit.mjs';

try {
  for (const line of useDrey({ project: process.cwd(), args: process.argv.slice(2) })) console.log(line);
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
