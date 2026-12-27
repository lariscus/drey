/**
 * What a new plugin begins with (`starter/` in the kit): the tools of the example and, in place of its web links, a
 * plugin that loads and does nothing. `use-drey.mjs <kit> --new` writes it out under a name.
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lockFor } from './lock-file.mjs';

/** Of the example, what belongs to its web links and not to every plugin. */
const OF_THE_EXAMPLE = ['README.md', 'AGENTS.md', 'docs', 'try', 'e2e/weblinks.spec.ts', 'plugin/plugin.json', 'plugin/strings.en.json', 'plugin/main/index.ts', 'plugin/main/index.spec.ts', 'plugin/renderer', 'plugin/shared/links.ts'];

/** The commands beside those of the example. */
const CHECK = 'npm run typecheck && npm run lint && npm test';

/** Writes the starter into `into`; `example` is the example's manifest with the versions of the kit. */
export function writeStarter(repoRoot, into, example) {
  const sample = path.join(repoRoot, 'scripts/dev-kit/sample');
  const left = new Set(OF_THE_EXAMPLE.map((name) => path.join(sample, name)));
  cpSync(sample, into, { recursive: true, filter: (file) => !left.has(path.normalize(file)) });
  cpSync(path.join(repoRoot, 'scripts/dev-kit/starter'), into, { recursive: true });
  const manifest = { ...example, name: '{{id}}', version: '0.0.0', scripts: { ...example.scripts, check: CHECK } };
  const lock = lockFor(manifest, JSON.parse(readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8')));
  for (const [name, content] of [['package.json', manifest], ['package-lock.json', lock]]) writeFileSync(path.join(into, name), `${JSON.stringify(content, null, 2)}\n`);
}
