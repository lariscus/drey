import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Linter } from 'eslint';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readZipEntries } from '../../../shared/node/zip-entries';
import { PLUGIN_API_VERSION } from '../../../shared/plugin-api';
import { iconNames } from '../icon-names.mjs';
import { buildPlugin as build } from './build-plugin.mjs';
import { pluginRules } from './eslint.mjs';
import { packagePlugin } from './package-plugin.mjs';

const HOST = { drey: '0.9.0', plugins: [{ id: 'tags', name: 'Tags' }], icons: iconNames(path.resolve(import.meta.dirname, '../../..')) };
const MANIFEST = { id: 'words', name: 'Words', version: '1.0.0', requires: { sdk: `${PLUGIN_API_VERSION.major}.0` }, main: 'main/index.js', renderer: 'renderer/index.js', css: ['renderer/words.css'] };
const buildPlugin = (options) => build({ ...options, host: HOST });

describe('the build of a plugin in its own repository', () => {
  let project, plugin, out;
  beforeEach(() => {
    project = mkdtempSync(path.join(tmpdir(), 'plugin-tools-'));
    [plugin, out] = [path.join(project, 'plugin'), path.join(project, 'dist', 'words')];
    put('package.json', '{ "type": "module" }');
    put('plugin/plugin.json', JSON.stringify(MANIFEST));
    put('plugin/strings.en.json', '{}');
    put('plugin/shared/count.ts', 'export const count = (text: string): number => text.length;');
    put('plugin/main/index.ts', "import { count } from '../shared/count';\nexport default { activate: () => count('four') };");
    put('plugin/renderer/index.ts', "import { count } from '../shared/count';\nexport default { activate: () => count('four') };");
    put('plugin/renderer/words.css', '.words {}');
  });
  afterEach(() => rmSync(project, { recursive: true, force: true }));
  const put = (name, text) => {
    mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    writeFileSync(path.join(project, name), text);
  };

  it('gives a main side that loads although the project around it is one of ES modules', async () => {
    await buildPlugin({ plugin, out });
    expect(createRequire(import.meta.url)(path.join(out, 'main', 'index.js')).default.activate()).toBe(4);
  });

  it('writes the window side as a module, with the files both read, and replaces its own earlier build', async () => {
    await buildPlugin({ plugin, out });
    put('dist/words/old.txt', '');
    await buildPlugin({ plugin, out });
    expect(readFileSync(path.join(out, 'renderer', 'index.js'), 'utf8')).toContain('export {');
    expect(['plugin.json', 'strings.en.json', 'renderer/words.css', 'old.txt'].map((file) => existsSync(path.join(out, file)))).toEqual([true, true, true, false]);
  });

  it('leaves a folder alone that holds something else', async () => {
    put('dist/words/mine.txt', '');
    await expect(buildPlugin({ plugin, out })).rejects.toThrow('holds no build of words');
    expect(existsSync(path.join(out, 'mine.txt'))).toBe(true);
  });

  it('refuses a package in the window side, and names a file of plugin.json that is not there', async () => {
    put('plugin/renderer/index.ts', "import { EditorView } from '@codemirror/view';\nexport default EditorView;");
    await expect(buildPlugin({ plugin, out })).rejects.toMatchObject({ errors: [{ text: expect.stringContaining('imports the package "@codemirror/view" at run time') }] });
    put('plugin/renderer/index.ts', 'export default {};');
    rmSync(path.join(plugin, 'renderer', 'words.css'));
    await expect(buildPlugin({ plugin, out })).rejects.toThrow('renderer/words.css');
  });

  it('ends the build for a stylesheet plugin.json does not name, with the line to write there, and leaves no build behind', async () => {
    put('plugin/renderer/panel/list.css', '.words-list {}');
    await expect(buildPlugin({ plugin, out })).rejects.toThrow('Drey does not load renderer/panel/list.css, because plugin.json does not name it: write "css": ["renderer/words.css", "renderer/panel/list.css"] in plugin.json.');
    expect(existsSync(out)).toBe(false);
  });

  it('takes a stylesheet that a named one imports', async () => {
    put('plugin/renderer/words.css', '@import "./panel/list.css";\n@import url(rows.css);');
    put('plugin/renderer/panel/list.css', '.words-list {}');
    put('plugin/renderer/rows.css', '.words-row {}');
    await expect(buildPlugin({ plugin, out })).resolves.toMatchObject({ id: 'words' });
  });

  it('wants the stylesheet the build writes from the imports of the code named, not the imported ones', async () => {
    put('plugin/renderer/index.ts', "import './list.css';\nexport default {};");
    put('plugin/renderer/list.css', '.words-list {}');
    await expect(buildPlugin({ plugin, out })).rejects.toThrow('Drey does not load renderer/index.css, because plugin.json does not name it: write "css": ["renderer/words.css", "renderer/index.css"] in plugin.json.');
    put('plugin/plugin.json', JSON.stringify({ ...MANIFEST, css: ['renderer/words.css', 'renderer/index.css'] }));
    await expect(buildPlugin({ plugin, out })).resolves.toMatchObject({ id: 'words' });
  });

  it('refuses every text Drey would refuse, each with an allowed key, and leaves no build behind', async () => {
    put('plugin/strings.en.json', JSON.stringify({ 'words.putOff': 'Put off', 'words.put-off': 'Put off', 'other.title': 'Title', 'words.count': '{n', 'words.put_off': 'Put off' }));
    const refusal = await buildPlugin({ plugin, out }).catch((error) => error.message);
    expect(refusal.match(/Allowed is words\.put_off\./g)).toHaveLength(2);
    expect(refusal).toContain('other.title, which is outside its text areas. A key begins with the id of the plugin, such as words.title');
    expect(refusal).toContain('words.count is not a valid ICU message');
    expect(refusal.split('\n- ')).toHaveLength(5);
    expect(existsSync(out)).toBe(false);
  });

  it.each([
    [{ id: 'Words' }, 'such as "note-tools" (got "Words")'],
    [{ id: 'tags' }, '"tags" is a built-in plugin of this Drey'],
    [{ requires: { sdk: `${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor + 1}` } }, `at most { "sdk": "${PLUGIN_API_VERSION.major}.${PLUGIN_API_VERSION.minor}"`],
  ])('refuses the manifest with %j', async (change, said) => {
    put('plugin/plugin.json', JSON.stringify({ ...MANIFEST, ...change }));
    await expect(buildPlugin({ plugin })).rejects.toThrow(said);
  });

  it('builds and names each icon Drey does not have, with its file and line, near names and where the names are', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    put('plugin/shared/count.ts', "export const count = (text: string): number => text.length;\nexport const ROW = { icon: 'trash' };");
    put('plugin/renderer/index.ts', [
      "import { count, ROW } from '../shared/count';",
      "// { icon: 'in-a-comment' }",
      "export default { activate: (api) => [ROW, count(''), api.ui.icon('copyy'), api.ui.icon('copy', 16), api.ui.icon(ROW.icon),",
      "  api.ui.registerWidget({ id: 'words', icon: count('') > 0 ? 'link' : 'chain-link' }), { icon: '\u2713' }] };",
    ].join('\n'));
    const { warnings } = await buildPlugin({ plugin, out });
    expect(warnings.map((line) => line.replace(/ Near: [^.]*\./, ''))).toEqual([
      expect.stringMatching(/renderer\/index\.ts:3: "copyy" is not an icon of Drey\..*\.drey-docs\/authoring\/icons\.md/),
      expect.stringMatching(/renderer\/index\.ts:4: "chain-link" is not an icon of Drey\./),
    ]);
    expect(warnings[0]).toContain('Near: copy');
    expect(warnings[1]).toContain('link');
    expect(warn.mock.calls.map(([line]) => line)).toEqual(warnings.map((line) => `Warning: ${line}`));
    expect(existsSync(path.join(out, 'renderer', 'index.js'))).toBe(true);
    warn.mockRestore();
  });

  it('packs the build into a zip the installer reads, with the execute bit of a program on every system', async () => {
    put('plugin/vendor/tool.sh', '#!/bin/sh\n');
    put('plugin/vendor/größe.txt', 'text');
    const file = await packagePlugin({ plugin, host: HOST });
    expect(path.relative(project, file).replaceAll('\\', '/')).toBe('dist/words-1.0.0.zip');
    const entries = [...readZipEntries(readFileSync(file))];
    expect(entries.map(({ name, executable }) => [name, executable])).toEqual([
      ['größe.txt', false], ['main/index.js', false], ['main/index.js.map', false], ['plugin.json', false], ['renderer/index.js', false],
      ['renderer/index.js.map', false], ['renderer/words.css', false], ['strings.en.json', false], ['tool.sh', true],
    ]);
    expect(entries.find(({ name }) => name === 'plugin.json').data.equals(readFileSync(path.join(out, 'plugin.json')))).toBe(true);
  });
});

describe('the lint rules for a plugin', () => {
  const messages = (file, code) => new Linter({ cwd: process.cwd() }).verify(code, pluginRules('plugin'), { filename: path.join(process.cwd(), file) }).map(({ ruleId }) => ruleId);
  const RULE = '@typescript-eslint/no-restricted-imports';

  it.each([
    ['plugin/main/a.ts', "import { x } from '@drey/kernel/internal/y';", [RULE]],
    ['plugin/main/a.ts', "import { fakeMainContext } from '@drey/kernel/testing';", [RULE]],
    ['plugin/main/a.spec.ts', "import { fakeMainContext } from '@drey/kernel/testing';", []],
    ['plugin/renderer/a.ts', "import { EditorView } from '@codemirror/view';", [RULE]],
    ['plugin/renderer/a.ts', "import type { EditorView } from '@codemirror/view';", []],
    ['plugin/renderer/a.ts', "import fs from 'node:fs';", ['no-restricted-imports']],
    ['plugin/renderer/a.ts', "void import('node:fs');", ['inline-imports/no-restricted']],
    ['plugin/renderer/a.ts', "void import('@codemirror/view');", [RULE]],
    ['plugin/main/a.ts', "import fs from 'node:fs';", []],
  ])('%s: %s', (file, code, expected) => expect(messages(file, code)).toEqual(expected));
});
