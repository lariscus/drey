/**
 * The program that reads code facts, one job per start, nothing written but its answer:
 *
 * - `read <typescript> <files>`: the names of the code left out (`headOf`) and a tree of so many files on standard input, as `git cat-file --batch` prints it, its facts on standard output;
 *   `<typescript>` is the folder of the TypeScript that ships with this program;
 * - `compare <before.json> <after.json>`: what git says of the two trees as JSON on standard input, the change on standard output;
 * - `propose <facts.json>`: a first `parts-of-code.yaml` for the owner to correct.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type ts from 'typescript';
import { readBatch, splitHead } from './batch-reader';
import { compareTrees, type GitChange } from './compare';
import { KEPT_FACTS_DAMAGED, type TreeFacts } from './facts';
import { LibraryFiles } from './library-files';
import { proposeParts } from './propose-parts';
import { treeFacts } from './tree-facts';

const input = (): Buffer => readFileSync(0);

function factsIn(file: string): TreeFacts {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as TreeFacts;
  } catch {
    throw new Error(KEPT_FACTS_DAMAGED);
  }
}

function typescriptOf(library: LibraryFiles): typeof ts {
  return createRequire(`${library.root}/code-facts.js`)(`${library.root}/lib/typescript.js`) as typeof ts;
}

function answer([job, first = '', second = '']: readonly string[]): string {
  switch (job) {
    case 'read': {
      const library = new LibraryFiles(first);
      const { excluded, batch } = splitHead(input());
      const tree = { ...readBatch(batch), excluded };
      if (tree.texts.size !== Number(second)) {
        throw new Error(`git gave ${tree.texts.size} of ${second} files`);
      }
      return JSON.stringify(treeFacts(typescriptOf(library), tree, library));
    }
    case 'compare':
      return JSON.stringify(compareTrees(factsIn(first), factsIn(second), JSON.parse(input().toString('utf8')) as GitChange));
    case 'propose':
      return proposeParts(factsIn(first));
    default:
      throw new Error(`unknown job ${String(job)}`);
  }
}

/** Does one job: its answer goes to standard output, a failure in one line to standard error. */
export function runCodeFacts(args: readonly string[]): void {
  try {
    process.stdout.write(answer(args));
  } catch (error) {
    process.stderr.write(`code-facts: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
