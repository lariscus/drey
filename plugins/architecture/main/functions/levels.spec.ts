import { describe, expect, it } from 'vitest';
import { factsWith } from '../../../../packages/code-facts/src/tiny-tree.fake';
import { CodeMap } from '../../shared/code-map';
import { allCallsOf } from '../../shared/functions/all-calls';
import { readGroup, readPicture, readSystem } from '../../shared/functions/choice';
import type { FunctionPicture } from '../../shared/functions/function-picture';
import { insideOf } from '../../shared/functions/inside';
import { inFolders } from '../../shared/functions/system-picture';
import { weightOf } from '../../shared/page-places';
import { titleOf } from '../pages';
import { drawFunction } from './draw-function';
import { SystemDrawer } from './draw-system';

/** The whole project, and one component from the inside: every number and every name comes from the facts. */

const facts = factsWith({
  'app/types.ts': "export interface Note { readonly path: string }\nexport interface Order extends Note { text?: string }\nexport type Answer = { ok: true; at: number } | { ok: false };\n",
  'app/desk.ts': "import type { Shelf } from './shelf';\nexport class Desk {\n  constructor(private readonly shelf: Shelf) {}\n  send(): void { this.first(); this.shelf.put({ path: 'a' }, 1); }\n  private first(): void { this.shelf.look(); }\n}\nexport class Visitor { constructor(shelf: Shelf) { shelf.look(); } }\n",
  'app/shelf.ts': "import type { Answer, Order } from './types';\nexport class Shelf {\n  /** Puts one on it. Then more. */\n  async put(order: Order, count: number): Promise<Answer | null> { this.look(); return null; }\n  look() { return 1; }\n}\n",
});
const LANES = [{ title: 'App', folder: 'app', column: 0, blocks: ['Desk', 'Shelf'] }];
const WAY = [{ does: 'x', from: 'Desk', in: 'send', to: 'Shelf', name: 'put' }];

function drawn(): FunctionPicture {
  const choice = readPicture(JSON.stringify({ name: 'Put', page: 'p.md', sentence: 's', way: WAY, lanes: LANES })).value!;
  const group = readGroup(JSON.stringify({ group: 'g', pictures: ['p'] })).value!;
  return drawFunction({ facts, map: new CodeMap(facts) }, { id: 'p', group, choice, page: 'p.md', pageText: '# Put\n\nShelves.\n\nThe `Shelf` keeps it.\n' });
}

describe('a component from the inside', () => {
  it('has its members with their comment, and what goes over and comes back with the fields', () => {
    const picture = drawn();
    const shelf = picture.blocks.find(({ name }) => name === 'Shelf')!;
    expect(shelf.members.map(({ name, says, calls, back }) => [name, says, Object.keys(calls), back?.name])).toEqual([['put', 'Puts one on it.', ['look'], 'Answer'], ['look', '', [], undefined]]);
    expect(picture.connections.find(({ label }) => label === 'put')).toMatchObject({
      over: [{ name: '', fields: [{ name: 'count', type: 'number' }] }, { name: 'Order', fields: [{ name: 'text?', type: 'string' }, { name: 'path', type: 'string' }] }],
      back: { name: 'Answer', fields: [{ name: 'ok', type: 'true | false' }, { name: 'at?', type: 'number' }] },
    });
    expect(shelf.docLine).toBe(5);
  });

  it('says who else uses it, and which members have to do with whom', () => {
    const picture = drawn();
    const shelf = picture.blocks.find(({ name }) => name === 'Shelf')!;
    expect(shelf.outside.usedBy.map(({ name }) => name)).toEqual(['Visitor']);
    const { callers, routes } = insideOf(picture, shelf, null);
    expect(callers).toEqual(['Desk']);
    expect(routes.map(({ id }) => id)).toEqual(['caller|Desk>member|put', 'caller|Desk>member|look', 'put>look']);
  });
});

describe('text from the project', () => {
  // Each of these kept the main process busy for minutes, or for ever.
  it('is gone through in no time, however it is written', () => {
    const channel = factsWith({ 'app/one.ts': "import { ipcMain, ipcRenderer } from 'electron';\nexport class One { ask(): void { void ipcRenderer.invoke(''); } }\nexport class Two { constructor() { ipcMain.handle('', () => 1); } }\n" });
    const choice = readPicture(JSON.stringify({ name: 'n', page: 'p.md', sentence: 's', way: [], lanes: [{ title: 'App', folder: 'app', column: 0, blocks: ['One', 'Two'] }] })).value!;
    const group = readGroup(JSON.stringify({ group: 'g', pictures: ['p'] })).value!;
    expect(drawFunction({ facts: channel, map: new CodeMap(channel) }, { id: 'p', group, choice, page: 'p.md', pageText: '# One\n' }).connections.map(({ docLine }) => docLine)).toEqual([0]);
    expect(titleOf({ path: 'a.md', text: `# a${' '.repeat(100_000)}x ##\n` })).toMatch(/^a.*x$/);
    expect(weightOf(`\`${'One '.repeat(100_000)}`, 'One')).toBe(0);
    expect(weightOf('`One` and `new One()`, not `Ones`', 'One')).toBe(2);
  });
});

describe('all calls', () => {
  it('follow the source text through the private members, and say what was there before', () => {
    const { start, rows } = allCallsOf(drawn())!;
    expect(start).toMatchObject({ block: 'Desk', member: 'send' });
    expect(rows.map(({ kind, member, connection, depth }) => `${kind} ${member} ${connection?.label} ${depth}`)).toEqual(['call first look 0', 'call send put 0']);
  });
});

describe('the whole project', () => {
  it('is counted by files, lines and imports, and says what lies in no part', () => {
    const parts = [
      { name: 'App', does: 'a', column: 0, row: 0, folders: ['app'], page: 'app.md' },
      { name: 'Core', does: 'c', column: 1, row: 0, folders: ['packages/core'], page: 'gone.md' },
    ];
    const choice = readSystem(JSON.stringify({ name: 'Tiny', page: 'app.md', parts, quiet: ['App > Core'] })).value!;
    const { parts: [app, core], links, rest } = new SystemDrawer(facts, choice, new Set(['app.md'])).draw([drawn()]);
    expect(app).toMatchObject({ files: 4, page: 'app.md', functions: [{ id: 'p', blocks: ['Desk', 'Shelf'] }] });
    expect(core).toMatchObject({ files: 3, lines: 4, page: null, most: [{ name: 'packages/core/src/notes/store.ts', count: 2 }, { count: 0 }, { count: 0 }] });
    expect(links).toEqual([{ id: 'imports|App|Core', from: 'App', to: 'Core', kind: 'imports', count: 1, taking: [{ name: 'app/main.ts', at: { file: 'app/main.ts', line: 1 }, count: 1 }], isQuiet: true }]);
    expect(rest).toEqual([{ folder: 'packages/view', files: 1 }]);
  });

  it('refuses a folder that would take for ever to look for, and too many of anything', () => {
    const systemWith = (folders: readonly string[]): readonly string[] => readSystem(JSON.stringify({ name: 'T', page: 'p', parts: [{ name: 'A', does: 'a', column: 0, row: 0, folders, page: 'p' }] })).faults;
    expect(systemWith(['plugins/*/main', 'libs/ui-*'])).toEqual([]);
    expect(systemWith(['*'.repeat(30)])[0]).toContain('two stars in one name');
    expect(systemWith(['*/*/*/*/*'])[0]).toContain('more than 4 stars');
    expect(systemWith(Array.from({ length: 201 }, (_, i) => `a${i}`))[0]).toContain('more than 200 entries');
    expect(inFolders(['*'.repeat(30)]).test(`${'a'.repeat(60)}!`)).toBe(false);
  });
});
