import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isLicenceText } from './bundled-licenses.mjs';
import { manifestOf, vendoredLicenses } from './vendored-licenses.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../src/assets/licenses.json', import.meta.url), 'utf8'));

/** What names its licence without the text: lazy-val's repository publishes none, its package.json says MIT. The list says that. */
const TEXT_MISSING = ['lazy-val'];

describe('what a build of Drey carries', () => {
  it('stands in the committed list: every package that is no tool of the checkout, in the version of the lock file', () => {
    const listed = new Set(manifest.packages.map(({ name, version }) => `${name}@${version}`));
    const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8')).packages;
    const carried = Object.entries(lock).filter(([at, info]) => at.includes('node_modules/') && !info.link && !info.dev && !info.devOptional && info.os?.includes('darwin') !== true);
    expect(carried.length).toBeGreaterThan(200);
    expect(carried.map(([at, info]) => `${info.name ?? at.split('node_modules/').pop()}@${info.version}`).filter((id) => !listed.has(id))).toEqual([]);
  });

  it('comes with the text of its licence, not only its name', () => {
    // draw.io ships its licence file beside the editor.
    const without = manifest.packages.filter(({ licenseText }) => !isLicenceText(licenseText)).map(({ name }) => name);
    expect(without.filter((name) => !name.startsWith('draw.io')).sort()).toEqual([...TEXT_MISSING].sort());
  });
});

describe('the vendored licences', () => {
  it('stand in the committed manifest as the generator would write them', () => {
    for (const expected of vendoredLicenses(root)) {
      expect(manifest.packages.find((dep) => dep.name === expected.name)).toEqual(expected);
    }
    expect(manifest.count).toBe(manifest.packages.length);
  });

  it('are brought up to date without the npm packages: the committed manifest comes out as it is', () => {
    expect(manifestOf(root, manifest.packages)).toEqual(manifest);
  });

  it('give a package without a licence text the one of its project, and say when there is none', () => {
    const readme = (name) => ({ name, version: '1.0.0', license: 'MIT', repository: null, publisher: null, licenseText: `# ${name}` });
    const { packages } = manifestOf(root, ['franc-min', 'lazy-val', 'other'].map(readme));
    const textOf = (wanted) => packages.find(({ name }) => name === wanted).licenseText;
    expect(textOf('franc-min')).toContain('Titus Wormer');
    expect(textOf('lazy-val')).toContain('Neither the package nor its repository holds a licence text');
    expect(textOf('other')).toBe('# other');
  });

  it('carry a text each, under a name of its own', () => {
    // npm packages repeat a name across versions; a vendored entry must not repeat any.
    const names = manifest.packages.map((dep) => dep.name);
    for (const { name } of vendoredLicenses(root)) {
      expect(names.filter((other) => other === name)).toHaveLength(1);
    }
    expect(vendoredLicenses(root).filter((dep) => !dep.licenseText.trim())).toEqual([]);
  });
});
