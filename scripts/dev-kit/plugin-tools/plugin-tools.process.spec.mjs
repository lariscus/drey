import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Linter } from 'eslint';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlugin } from './build-plugin.mjs';
import { pluginRules } from './eslint.mjs';

describe('the build of a plugin in its own repository', () => {
  let project, plugin, out;
  beforeEach(() => {
    project = mkdtempSync(path.join(tmpdir(), 'plugin-tools-'));
    [plugin, out] = [path.join(project, 'plugin'), path.join(project, 'dist', 'words')];
    put('package.json', '{ "type": "module" }');
    put('plugin/plugin.json', JSON.stringify({ id: 'words', main: 'main/index.js', renderer: 'renderer/index.js', css: ['renderer/words.css'] }));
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
