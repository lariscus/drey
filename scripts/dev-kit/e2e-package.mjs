/** `@drey/e2e`: the kit of `e2e/fixtures/kit` and the helpers for the parts of Drey's window a plugin meets. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from '../packages/compile.mjs';
import { builtPath } from '../packages/layout.mjs';
import { exportsOf } from '../packages/manifests.mjs';
import { isCopied } from './source-copy.mjs';

/** Subpath -> source. A helper of Crew's screens stays with Crew. */
export const E2E_ENTRIES = {
  '': 'e2e/fixtures/kit/index.ts',
  sweep: 'e2e/fixtures/kit/sweep.ts',
  ...Object.fromEntries(
    ['active-note', 'asset-url', 'assistant-head', 'composer-send', 'dock-panel', 'editor-mode', 'fake-github', 'menu', 'native-dialogs', 'scripted-model', 'tabs', 'terminal-panel', 'view-switcher', 'worker-port'].map((name) => [
      name,
      `e2e/fixtures/${name}.ts`,
    ]),
  ),
};

const PEER = '@playwright/test';

/** Compiles the entries and what they reach; fails on a file that is not Drey's to give. */
export function compileE2e(repoRoot, entries = E2E_ENTRIES) {
  const units = compile(repoRoot, Object.values(entries));
  // `isCopied` leaves `e2e/` out of the sources of the application; the fixtures themselves are what this package is.
  const foreign = [...units.keys()].filter((file) => !file.startsWith('e2e/fixtures/') && !isCopied(file));
  if (foreign.length > 0) throw new Error(`@drey/e2e would carry files that are not of Drey: ${foreign.join(', ')}`);
  const outside = new Set([...units.values()].flatMap(({ jsNeeds }) => [...jsNeeds]).filter((need) => !units.has(need) && !/^node:|^electron$/.test(need)));
  outside.delete(PEER);
  if (outside.size > 0) throw new Error(`@drey/e2e needs packages it does not name: ${[...outside].join(', ')}`);
  return units;
}

/** Writes the package into `folder` and returns its manifest. */
export function writeE2ePackage(repoRoot, folder, root) {
  for (const [file, { js, types, map }] of compileE2e(repoRoot)) {
    const code = builtPath(file, 'js');
    put(folder, code, map ? `${js.replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n')}//# sourceMappingURL=${path.basename(code)}.map\n` : js);
    if (map) put(folder, `${code}.map`, map);
    if (types) put(folder, builtPath(file, 'types'), types);
  }
  const entries = Object.entries(E2E_ENTRIES).map(([subpath, file]) => ({ subpath, file, runtime: true }));
  const manifest = {
    name: '@drey/e2e',
    version: root.version,
    description: 'Drey launched for a Playwright test, and helpers for the parts of its window.',
    license: root.license,
    author: root.author,
    repository: root.repository,
    type: 'module',
    engines: root.engines,
    exports: exportsOf(entries, []),
    peerDependencies: { [PEER]: root.devDependencies[PEER] },
  };
  put(folder, 'package.json', `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function put(folder, file, text) {
  const target = path.join(folder, ...file.split('/'));
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}
