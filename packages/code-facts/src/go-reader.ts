import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inputOf, MOST_MEMORY, TOO_LARGE, type ForeignAnswer } from './foreign-answer';

/** As Go calls `fs.read` and `fs.write`: file, bytes, from, size, position, done. */
type PipeCall = [fd: number, bytes: Uint8Array, from: number, size: number, at: unknown, done: (error: null, size: number) => void];

/** What `wasm_exec.js`, the other half of every Go program as WebAssembly, puts into the global scope. */
interface GoRuntime {
  readonly importObject: { readonly gojs: Record<string, (stack: number) => void> };
  exit: (code: number) => void;
  run(instance: WebAssembly.Instance): Promise<void>;
}

/**
 * Go speaks to its system through an object `fs`. This one has the input and the output and nothing else, so the reader
 * has no way to a file even where this process has one.
 */
function pipesOf(input: Buffer, output: Buffer[], fail: (error: unknown) => void): object {
  let at = 0;
  const refuse = (...args: unknown[]): void => (args.at(-1) as (error: Error) => void)(Object.assign(new Error('not allowed'), { code: 'EPERM' }));
  // Go goes on inside `done`, so what it breaks off with comes out here.
  const answer = (done: PipeCall[5], size: number): void => void setImmediate(() => { try { done(null, size); } catch (error) { fail(error); } });
  const writeSync = (fd: number, bytes: Uint8Array): number => {
    if (fd === 1) {
      output.push(Buffer.from(bytes));
    } else {
      process.stderr.write(bytes);
    }
    return bytes.length;
  };
  return {
    constants: { O_WRONLY: -1, O_RDWR: -1, O_CREAT: -1, O_TRUNC: -1, O_APPEND: -1, O_EXCL: -1, O_DIRECTORY: -1 },
    writeSync,
    write: (...[fd, bytes, from, size, , done]: PipeCall) => answer(done, writeSync(fd, bytes.subarray(from, from + size))),
    read: (...[, bytes, from, size, , done]: PipeCall) => {
      const count = input.copy(bytes, from, at, at + size);
      at += count;
      answer(done, count);
    },
    ...Object.fromEntries(['open', 'stat', 'lstat', 'fstat', 'readdir', 'close', 'fsync'].map((name) => [name, refuse])),
  };
}

/** Runs the reader of Go (`readers/go`) out of its folder. */
export async function readGo(folder: string, texts: ReadonlyMap<string, string>): Promise<ForeignAnswer> {
  const scope = globalThis as unknown as { fs: object; Go: new () => GoRuntime };
  const output: Buffer[] = [];
  let code = 0;
  const broken = new Promise<never>((_, reject) => (scope.fs = pipesOf(Buffer.from(inputOf(texts)), output, reject)));
  createRequire(`${folder}/`)('./wasm_exec.js');
  const go = new scope.Go();
  go.exit = (ended) => void (code = ended);
  const grown = go.importObject.gojs['runtime.resetMemoryDataView']!;
  const made = await WebAssembly.instantiate(readFileSync(`${folder}/go-facts.wasm`) as BufferSource, {
    gojs: {
      ...go.importObject.gojs,
      'runtime.resetMemoryDataView': (stack: number) => {
        grown(stack);
        if ((made.instance.exports['mem'] as WebAssembly.Memory).buffer.byteLength > MOST_MEMORY) {
          throw new Error(TOO_LARGE);
        }
      },
    },
  });
  await Promise.race([go.run(made.instance), broken]);
  if (code !== 0) {
    throw new Error(`the reader of Go ended with code ${code}`);
  }
  return JSON.parse(Buffer.concat(output).toString('utf8')) as ForeignAnswer;
}
