/**
 * What plugins in other repositories take from Drey: `taken.json` beside this file, one record per file, names and use.
 * The packages open exactly this. A plugin that needs more gets a record here, and the file a line in `reviewed.mjs`
 * where that asks for one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const LIST = 'scripts/packages/taken.json';

/** `{ from, line, to, names, runtime, test }` for each record. `names` null means the whole module. */
export function takenImports(repoRoot) {
  return JSON.parse(readFileSync(path.join(repoRoot, LIST), 'utf8')).map((record, at) => ({ from: LIST, line: at + 1, ...record }));
}
