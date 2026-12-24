/** What the compiler step writes: module names that hold in the packages, sources in the maps, JSON as a module. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile, crossSpecifiers } from './compile.mjs';

const SOURCES = {
  'shared/i18n/index.ts': "import en from './en.json';\nimport type { PluginMessageKey } from './plugin-message-keys';\nexport type Key = keyof typeof en | PluginMessageKey;\nexport const text: string = en['a.b'];\n",
  'shared/i18n/en.json': '{ "a.b": "Text" }',
  'shared/i18n/plugin-message-keys.ts': "export interface ExtraMessageKeys {}\nexport type PluginMessageKey = keyof ExtraMessageKeys;\n",
  'shared/used.ts': 'export interface Shape { a: number }\nexport const used = 1;\n',
  'libs/cards/src/card.ts': "import { used, type Shape } from '../../../shared/used';\r\nimport { type Key } from '../../../shared/i18n';\r\nimport { near } from './near';\r\nexport const card = (s: Shape, k: Key) => [s, k, used, near];\r\nexport const later = () => import('./near');\r\nexport const inferred = () => near;\r\n",
  'libs/cards/src/near.ts': "import type { Shape } from '../../../shared/used';\nexport const near: Shape = { a: 1 };\n",
};

let repo;
let units;
beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'compile-'));
  for (const [file, text] of Object.entries(SOURCES)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
  units = compile(repo, ['libs/cards/src/card.ts']);
}, 30_000);
afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe('compile', () => {
  it('writes the ending of a file next door, and marks a file of another package', () => {
    const { js } = units.get('libs/cards/src/card.ts');
    expect(js).toContain("from './near.js'");
    expect(js).toContain("import('./near.js')");
    expect(js).toContain("import { used } from 'drey-source:shared/used.ts'");
    expect(crossSpecifiers(js, (file) => `<${file}>`)).toContain("from '<shared/used.ts>'");
  });

  it('needs at run time only what the code still names', () => {
    const { jsNeeds, typeNeeds } = units.get('libs/cards/src/card.ts');
    expect([...jsNeeds].sort()).toEqual(['libs/cards/src/near.ts', 'shared/used.ts']);
    expect([...typeNeeds].sort()).toEqual(expect.arrayContaining(['shared/i18n/index.ts', 'shared/used.ts']));
  });

  it('puts the source into the map under its name in Drey, with one kind of line ending', () => {
    const map = JSON.parse(units.get('libs/cards/src/card.ts').map);
    expect(map.sources).toEqual(['drey:///libs/cards/src/card.ts']);
    expect(map.sourcesContent[0]).toBe(SOURCES['libs/cards/src/card.ts'].replaceAll('\r\n', '\n'));
    expect(units.get('libs/cards/src/card.ts').js).not.toContain('\r');
  });

  it('turns JSON into a module and keeps the list of keys open for a plugin', () => {
    expect(units.get('shared/i18n/index.ts').js).toContain("from './en.json.js'");
    expect(units.get('shared/i18n/en.json')).toMatchObject({ js: 'export default {\n  "a.b": "Text"\n};\n', types: expect.stringContaining('"a.b": string;') });
    expect(units.get('shared/i18n/plugin-message-keys.ts').types).toContain('export interface ExtraMessageKeys {');
    expect([...units.get('shared/i18n/plugin-message-keys.ts').typeNeeds]).toEqual([]);
  });
});
