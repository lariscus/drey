/** Runs `main` when the file at `url` is the program that was started; prints its line, or the error without a stack. */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function runAsProgram(url, main) {
  if (!process.argv[1] || realpathSync(process.argv[1]) !== realpathSync(fileURLToPath(url))) return;
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(error.errors?.map(({ text }) => text).join('\n') ?? error.message);
    process.exitCode = 1;
  }
}
