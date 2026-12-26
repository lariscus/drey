import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildInfo, runtimeManifest } from './app-build.mjs';
import { exampleManifest } from './example-manifest.mjs';
import { iconNames } from './icon-names.mjs';
import { WHERE_PATHS_LEAD, guidePages, linksInside, replaceSections } from './kit-docs.mjs';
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

describe("the example's list of what to install", () => {
  const sample = path.join(repoRoot, 'scripts/dev-kit/sample');
  const own = JSON.parse(readFileSync(path.join(sample, 'package.json'), 'utf8'));
  /** The package behind each program the example's scripts call. */
  const PROGRAMS = { tsc: 'typescript', eslint: 'eslint', vitest: 'vitest', playwright: '@playwright/test' };

  it('names every tool its scripts call, every package its files import and what its settings need', () => {
    const needed = new Set();
    for (const script of Object.values(own.scripts)) for (const part of script.split('&&')) if (PROGRAMS[part.trim().split(' ')[0]]) needed.add(PROGRAMS[part.trim().split(' ')[0]]);
    for (const entry of readdirSync(sample, { withFileTypes: true, recursive: true }).filter((one) => one.isFile())) {
      const text = readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
      for (const [, name] of text.matchAll(/(?:from|import)\s+'((?:@[\w-]+\/)?[\w-]+)[^']*'/g)) if (!name.startsWith('@drey/') && !name.startsWith('node')) needed.add(name);
      if (text.includes('@vitest-environment jsdom')) needed.add('jsdom');
      if (text.includes('"types": ["node"]')) needed.add('@types/node');
    }
    expect([...needed].filter((name) => !(name in own.devDependencies))).toEqual([]);
    for (const name of ['typescript-eslint', 'esbuild', 'electron']) expect(own.devDependencies).toHaveProperty([name]);
  });

  it('gets what the packages cannot work without, every entry at the version the kit is made with', () => {
    const packages = [{ dependencies: { '@drey/kernel': '1', yaml: '^2' }, peerDependencies: { eslint: '9', katex: '1' }, peerDependenciesMeta: { katex: { optional: true } } }];
    const made = exampleManifest({ name: 'x', devDependencies: { vitest: '*' } }, packages, (name) => `${name.length}.0.0`);
    expect(made).toEqual({ name: 'x', devDependencies: { eslint: '6.0.0', vitest: '6.0.0', yaml: '4.0.0' } });
  });
});

describe("the kit's guide", () => {
  const pages = guidePages(repoRoot);

  it("speaks of a repository of one's own: its folder, its commands, its tutorial", () => {
    const guide = pages.get('AUTHORING.md');
    for (const command of ['npm run build:plugins', 'npm run test:plugin', 'npm run dev', 'DREY_BUILD_SAMPLE_PLUGINS']) expect([...pages.values()].join('\n')).not.toContain(command);
    expect(guide).toContain('`npm run build` (`@drey/plugin-tools/build-plugin.mjs`) writes `dist/<id>/`');
    expect(guide).toContain('## Manifest');
    for (const command of ['npm run use:drey -- <kit> --take', 'npm run try', 'npm run package', 'Panels and plugins → Install…']) expect(pages.get('TUTORIAL.md')).toContain(command);
    for (const [name, text] of pages) if (name !== 'TUTORIAL.md') expect(text).toContain(WHERE_PATHS_LEAD);
  });

  it('carries the icon names of the app, read from where the app keeps them', () => {
    const names = iconNames(repoRoot);
    expect(names).toEqual(expect.arrayContaining(['chevron-right', 'copy', 'link', 'kanban']));
    const listed = [...pages.get('authoring/icons.md').matchAll(/^- `(.+)`$/gm)].map(([, name]) => name);
    expect(listed).toEqual([...names].sort());
    expect(pages.get('authoring/ui.md')).toContain('](icons.md)');
  });

  it('shows in its tutorial the example as it is', () => {
    for (const [, block] of pages.get('TUTORIAL.md').matchAll(/```(?:json|ts)\n([\s\S]*?)```/g)) {
      const lines = block.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('const plugin') && !line.startsWith('}') && !line.startsWith('export') && !line.startsWith('  activate'));
      const sources = ['plugin.json', 'main/index.ts', 'renderer/index.ts'].map((file) => readFileSync(path.join(repoRoot, 'scripts/dev-kit/sample/plugin', file), 'utf8').replaceAll('\r\n', '\n')).join('\n');
      expect(lines.filter((line) => !sources.includes(line))).toEqual([]);
    }
  });

  it('stops when a section it replaces is gone', () => {
    expect(replaceSections('# T\n\n## A\n\nold\n\n## B\n\nkept\n', '## A\n\nnew\n')).toBe('# T\n\n## A\n\nnew\n\n## B\n\nkept\n');
    expect(() => replaceSections('# T\n', '## Gone\n')).toThrow('no section "## Gone"');
  });
});
