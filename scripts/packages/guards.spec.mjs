/** What must hold on every commit so that the packages can be built; the build itself is `npm run check:packages`. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designTokens } from './design-tokens.mjs';
import { sdkReaches, unmappedProduct } from './guards.mjs';
import { internalSpecifierOf, ownerOf, productOwnerOf, specifierOf } from './layout.mjs';
import { exportsOf, manifestOf, thirdParty } from './manifests.mjs';
import { ASSETS, TESTING } from './reviewed.mjs';
import { takenImports } from './taken.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../..');

describe('in this repository', () => {
  it('the types of the SDK lead to nothing of the inside of Drey, not even through another file', () => {
    expect(sdkReaches(repoRoot)).toEqual([]);
  });

  it('product code of a plugin elsewhere takes nothing from Drey that no package carries', () => {
    expect(unmappedProduct(takenImports(repoRoot).map((site) => ({ ...site, specifier: productOwnerOf(site.to) })))).toEqual([]);
  }, 30_000); // reads some 3,000 files

  it('the fakes and the assets are where the packages take them from', () => {
    const named = [...Object.values(TESTING).flat(), ...Object.values(ASSETS).flatMap(Object.values)];
    expect(named.filter((file) => !existsSync(path.join(repoRoot, file)))).toEqual([]);
  });

  it('the design tokens can be cut out of the stylesheet, in every mode', () => {
    const tokens = designTokens(readFileSync(path.join(repoRoot, 'src/styles.css'), 'utf8'));
    for (const part of [":root {", ":root[data-theme='light'] {", '--text-primary:', '--space-4:']) expect(tokens).toContain(part);
    expect(tokens).not.toMatch(/@import|app-editor/);
  });
});

it('a :root rule that also draws is refused', () => {
  expect(() => designTokens(':root {\n  --a: 1px;\n  margin: 0;\n}\n')).toThrow('margin: 0');
});

it('names an entry after its place, and what is no entry as internal', () => {
  expect(['shared/plugin-api/index.ts', 'shared/llm/index.ts', 'packages/workspace/src/deny/read-gate.ts', 'libs/cards/src/plan-card.ts'].map(specifierOf)).toEqual(['@drey/plugin-sdk', '@drey/kernel/llm', '@drey/kernel/workspace/deny/read-gate', '@drey/ui/cards/plan-card']);
  expect(internalSpecifierOf('shared/markdown/emoji.ts')).toBe('@drey/kernel/internal/shared/markdown/emoji');
  expect(ownerOf('electron/main.ts')).toBeNull();
});

describe('the manifest', () => {
  const root = { license: 'x', author: 'x', repository: {}, engines: {}, dependencies: { yaml: '^2.0.0', '@codemirror/view': '^6.0.0' }, devDependencies: { '@types/yaml': '^1.0.0' } };
  const lock = { packages: { 'node_modules/@lezer/common': { version: '1.5.0' } } };

  it('leaves the one copy of the editor library to the consumer and takes a range from the lock file last', () => {
    expect(thirdParty(new Set(['yaml/browser', 'node:fs', 'fs']), new Set(['yaml', '@codemirror/view', '@lezer/common', '@drey/kernel']), root, lock)).toEqual({
      dependencies: { '@types/yaml': '^1.0.0', yaml: '^2.0.0' },
      peerDependencies: { '@codemirror/view': '^6.0.0', '@lezer/common': '^1.5.0' },
    });
    expect(() => thirdParty(new Set(['nobody']), new Set(), root, lock)).toThrow('nobody');
  });

  it('gives a type-only entry no code, and a sibling its exact version', () => {
    const exports = exportsOf([{ subpath: '', file: 'shared/a.ts', runtime: true }, { subpath: 't', file: 'shared/t.ts', runtime: false }], ['x.css']);
    expect(exports).toEqual({ '.': { types: './dist/shared/a.d.ts', default: './dist/shared/a.js' }, './t': { types: './dist/shared/t.d.ts' }, './x.css': './x.css' });
    const manifest = manifestOf({ pkg: { name: '@drey/ui', about: '' }, version: '1.0.0', root, exports, needs: { dependencies: {}, peerDependencies: {} }, siblings: [{ name: '@drey/kernel', version: '1.0.0' }] });
    expect(manifest.peerDependencies).toEqual({ '@drey/kernel': '1.0.0' });
  });
});
