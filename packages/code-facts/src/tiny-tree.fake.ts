import path from 'node:path';
import ts from 'typescript';
import type { TreeChange } from './change';
import { compareTrees, type GitChange } from './compare';
import type { TreeFacts } from './facts';
import { LibraryFiles } from './library-files';
import { treeFacts } from './tree-facts';
import { isExcludedCode, isWanted } from './tree-files';

type Files = Readonly<Record<string, string>>;

/** A project of two packages, an app and its documents, as small as each kind of fact allows. */
export const TINY: Files = {
  'package.json': '{ "name": "tiny", "dependencies": { "left": "1.0.0" }, "devDependencies": { "check": "1.0.0" } }',
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@core/*": ["packages/core/src/*"] } } }',
  'CLAUDE.md': '# Tiny\n\n## Architecture invariants\n\n- No server.\n\n## Other\n\nText.\n',
  'scripts/cycles-baseline.json': '[["a", "b"]]',
  'eslint.config.mjs': 'export default [];\n',
  'specs/note-schema.md': '# Notes\n\n```yaml\ntitle: a\ntopic: b\n```\n\nThey lie in `notes/`.\n',
  'docs/adr/0001-files.md': '# Files\n\n| **Status** | Accepted |\n\n## Decision\n\nFiles.\n\n## Consequences\n\nNone.\n',
  'packages/core/package.json': '{ "name": "@tiny/core" }',
  'packages/core/src/notes/store.ts': 'export interface Store { read(name: string): string; }\nexport class FileStore implements Store { read(name: string): string { return name; } private hidden(): void {} }\n',
  'packages/core/src/access/access.ts': 'export function mayRead(name: string): boolean { return name !== ""; }\n',
  'packages/core/src/words/text.ts': 'export const upper = (text: string): string => text.toUpperCase();\n',
  'packages/view/src/list/list.ts': "import type { Store } from '@core/notes/store';\nexport class List { constructor(private readonly store: Store) {} }\n",
  'app/main.ts': "import { FileStore } from '../packages/core/src/notes/store';\nimport { List } from '../packages/view/src/list/list';\nexport const list = new List(new FileStore());\n",
};

/** The folder of the TypeScript this very import brought: `<folder>/lib/typescript.js`. */
const library = new LibraryFiles(path.resolve(ts.sys.getExecutingFilePath(), '..', '..'));

/** The facts of the tiny project with these files put in or, with null, taken out. */
export const factsWith = (changed: Readonly<Record<string, string | null>> = {}): TreeFacts => factsOf({ ...TINY, ...changed });

/** The facts of these files alone. */
export function factsOf(all: Readonly<Record<string, string | null>>): TreeFacts {
  const files = Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== null);
  const wanted = files.filter(([path]) => isWanted(path));
  return treeFacts(ts, { texts: new Map(wanted), ids: new Map(wanted), excluded: files.map(([path]) => path).filter(isExcludedCode) }, library);
}

let before: TreeFacts | null = null;

/** What changed from the tiny project to one with these files. */
export function changeWith(changed: Readonly<Record<string, string | null>>, git: Partial<GitChange> = {}): TreeChange {
  before ??= factsWith();
  return compareTrees(before, factsWith(changed), { renames: git.renames ?? [], paths: git.paths ?? [] }).change;
}
