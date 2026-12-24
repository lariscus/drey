import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildInfo, runtimeManifest } from './app-build.mjs';
import { linksInside } from './kit-docs.mjs';
import { storedFormats } from './manifest.mjs';
import { closureOf, isLoaded, packagesNamedIn } from './runtime-modules.mjs';
import { isCopied, removeCopy } from './source-copy.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let temp;
beforeEach(() => {
  temp = mkdtempSync(path.join(tmpdir(), 'kit-parts-'));
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

const put = (name, text) => {
  mkdirSync(path.dirname(path.join(temp, name)), { recursive: true });
  writeFileSync(path.join(temp, name), text);
};

describe('the sources of the Drey in a kit', () => {
  it('leave out Crew and what no build step reads', () => {
    const files = ['electron/main.ts', 'plugins/tags/plugin.json', 'docs/manual/manual.md', 'plugins/tickets/plugin.json', 'packages/tickets-engine/src/a.ts', 'apps/mission-control/a.ts', 'libs/mission-ui/a.ts', 'specs/roadmap.md', 'docs/agents/ui.md', 'e2e/a.spec.ts'];
    expect(files.filter(isCopied)).toEqual(['electron/main.ts', 'plugins/tags/plugin.json', 'docs/manual/manual.md']);
  });

  it('are removed without a look into the packages they borrowed, and never with packages of their own', () => {
    put('installed/a.js', 'kept');
    put('copy/src/a.ts', '');
    symlinkSync(path.join(temp, 'installed'), path.join(temp, 'copy', 'node_modules'), 'junction');
    removeCopy(path.join(temp, 'copy'));
    expect(existsSync(path.join(temp, 'copy'))).toBe(false);
    expect(readFileSync(path.join(temp, 'installed', 'a.js'), 'utf8')).toBe('kept');
    put('real/node_modules/a.js', '');
    expect(() => removeCopy(path.join(temp, 'real'))).toThrow('is a real folder');
  });
});

describe('the packages the built Drey loads', () => {
  it('are found in imports, in require.resolve and in the names of the dictionaries, not in a bundled window side', () => {
    put('dist/main.js', "const a = require('yaml/x'); const b = import('@scope/pkg'); require('node:fs'); require('path'); require('./own');");
    put('dist/late.js', "load(require.resolve('node-pty')); const c = de ? 'dictionary-de' : null;");
    put('dist/plugins/a/renderer/index.js', "import 'left-out';");
    expect([...packagesNamedIn(path.join(temp, 'dist'))].sort()).toEqual(['@scope/pkg', 'dictionary-de', 'node-pty', 'yaml']);
  });

  it('come with what they need, from where Node finds it; one that is missing is named', () => {
    put('node_modules/a/package.json', JSON.stringify({ dependencies: { b: '1' }, optionalDependencies: { gone: '1' } }));
    put('node_modules/a/node_modules/b/package.json', '{}');
    put('node_modules/b/package.json', '{}');
    expect(closureOf(['a'], temp).map((folder) => path.relative(temp, folder).replaceAll('\\', '/'))).toEqual(['node_modules/a', 'node_modules/a/node_modules/b']);
    expect(() => closureOf(['c'], temp)).toThrow('loads c, which is not installed');
  });

  it('leave their sources and the binaries of other platforms behind', () => {
    const pty = 'C:/x/node_modules/node-pty';
    const kept = [`${pty}/lib/index.js`, `${pty}/prebuilds/win32-x64/pty.node`, `${pty}/LICENSE`];
    const dropped = [`${pty}/prebuilds/darwin-arm64/pty.node`, `${pty}/prebuilds/win32-x64/pty.pdb`, `${pty}/src/a.cc`, `${pty}/lib/a.test.js`, 'C:/x/node_modules/yaml/dist/a.d.ts'];
    expect([...kept, ...dropped].filter((file) => isLoaded(file, 'win32-x64'))).toEqual(kept);
  });
});

describe('what a kit says', () => {
  it('names no folder and no branch of the checkout on the About page', () => {
    expect(buildInfo({ buildNumber: 7, commit: 'abc', committedAt: '2026-01-01T00:00:00.000Z' })).toEqual({ buildNumber: 7, commit: 'abc', branch: 'dev-kit', checkoutPath: 'dev-kit', builtAt: '2026-01-01T00:00:00.000Z' });
  });

  it('keeps of package.json only what the app reads', () => {
    expect(Object.keys(runtimeManifest(JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))))).toEqual(['name', 'version', 'description', 'author', 'license', 'main']);
  });

  it('finds the number of every stored format in the sources', () => {
    expect(storedFormats(repoRoot)).toEqual({ 'app-config.json': expect.any(Number), 'vault-config.json': expect.any(Number), 'workspace-config.json': expect.any(Number) });
  });

  it('keeps the links of the guide that stay inside it', () => {
    const files = ['AUTHORING.md', 'authoring/ui.md'];
    const text = '[a](authoring/ui.md#x) [b](../docs/agents/ui.md) [`c`](../shared/plugin-api/) [d](#here) [e](https://example.org)';
    expect(linksInside(text, 'AUTHORING.md', files)).toBe('[a](authoring/ui.md#x) b `c` [d](#here) [e](https://example.org)');
    expect(linksInside('[a](../AUTHORING.md) [b](../../electron/x.ts)', 'authoring/ui.md', files)).toBe('[a](../AUTHORING.md) b');
  });
});
