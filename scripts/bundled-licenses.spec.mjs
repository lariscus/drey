import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { angularLicences, bundledPackages, licenceFile, licencesOf } from './bundled-licenses.mjs';
import { licenceTextsOf } from '../shared/licence-texts';

const MIT = 'Copyright (c) 2020 Ada\n\nPermission is hereby granted, free of charge, to any person';

let root = '';
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'bundled-licences-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function installed(name, files) {
  const folder = path.join(root, 'node_modules', name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version: '1.2.3', license: 'MIT' }));
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(folder, file), text);
  return { name, folder: `node_modules/${name}` };
}

const textOf = (name, files) => licencesOf(root, [installed(name, files)])[0].text;

describe('the packages in a bundle', () => {
  it('are those whose code is in it, scoped and nested ones too', () => {
    const inputs = { 'node_modules/yaml/a.js': 5, '../other/node_modules/@scope/b/node_modules/c/i.js': 2, 'node_modules/@scope/b/i.js': 1, 'node_modules/@scope/b/j.js': 1, 'node_modules/unused/i.js': 0, 'src/a.ts': 9 };
    const metafile = { outputs: { 'main.js': { inputs: Object.fromEntries(Object.entries(inputs).map(([file, bytesInOutput]) => [file, { bytesInOutput }])) } } };
    expect(bundledPackages(metafile).map(({ name, folder }) => [name, folder])).toEqual([
      ['c', '../other/node_modules/@scope/b/node_modules/c'],
      ['@scope/b', 'node_modules/@scope/b'],
      ['yaml', 'node_modules/yaml'],
    ]);
  });
});

describe('the licence of a package', () => {
  it('is its licence file, with a notice file where there is one', () => {
    expect(textOf('a', { 'LICENSE-MIT.txt': MIT.replaceAll('\n', '\r\n'), NOTICE: 'Made by Ada.' })).toBe(`${MIT}\n\nMade by Ada.`);
  });

  it('else the chapter of its README, only when that holds the text', () => {
    expect(textOf('b', { 'README.md': `# b\n\nUse it.\n\n## License\n\n${MIT}` })).toBe(`## License\n\n${MIT}`);
    expect(textOf('c', { 'readme.md': '# c\n\n## License\n\n[MIT](https://example.com/license)' })).toBeNull();
    expect(textOf('d', { 'license.js': 'module.exports = 1;' })).toBeNull();
  });

  it('missing, stops the build and names every such package once', () => {
    const packages = [installed('c', {}), installed('@s/e', {}), installed('a', { LICENSE: MIT }), installed('c', {})];
    expect(() => licenceFile('Heading', licencesOf(root, packages))).toThrow('bundled without a licence text: c 1.2.3 (MIT), @s/e 1.2.3 (MIT)');
  });

  it('stands once in the file, however many programs carry the package', () => {
    const a = installed('a', { LICENSE: MIT });
    expect(licenceFile('Heading', licencesOf(root, [a, a])).split('Permission is hereby granted')).toHaveLength(2);
  });
});

describe("Angular's list beside a page", () => {
  const list = (...parts) => {
    const file = path.join(root, '3rdpartylicenses.txt');
    const line = '-'.repeat(80);
    writeFileSync(file, `${line}\n${parts.join(`\n${line}\n`)}\n${line}\n`);
    return angularLicences(root, file);
  };

  it('is read package by package, also where a text holds a line of dashes itself', () => {
    const text = `${MIT}\n${'-'.repeat(80)}\nand a second part`;
    expect(list(`Package: a\nLicense: "MIT"\n\n${text}`, `Package: @s/b\nLicense: "ISC"\n\n${MIT}`)).toEqual([
      { name: 'a', license: 'MIT', text },
      { name: '@s/b', license: 'ISC', text: MIT },
    ]);
  });

  it('takes a text Angular left out from the installed package, and has none when that has none', () => {
    installed('a', { 'README.md': `## License\n${MIT}` });
    installed('c', {});
    expect(list('Package: a\nLicense: "MIT"\n', 'Package: c\nLicense: "MIT"\n', 'Package: gone\nLicense: "MIT"\n').map(({ text }) => text)).toEqual([`## License\n${MIT}`, null, null]);
  });

  it('must be there: a page without it was not built for a release', () => {
    expect(() => angularLicences(root, path.join(root, 'none.txt'))).toThrow('no licence list');
  });
});

describe('the written file, read by Drey', () => {
  it('reads every package of the list our builds write', () => {
    const licences = [
      { name: 'a 1.0.0', license: 'MIT', text: 'Permission is hereby granted\n\n==== not a border ====' },
      { name: 'b 2.0.0', license: 'see the text', text: 'Terms and conditions' },
    ];
    expect(licenceTextsOf('THIRD-PARTY-LICENSES.txt', licenceFile('Holds code of:', licences).replaceAll('\n', '\r\n'))).toEqual(licences);
  });
});
