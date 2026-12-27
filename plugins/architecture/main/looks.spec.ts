import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TreeFacts } from '../../../packages/code-facts/src';
import { factsWith } from '../../../packages/code-facts/src/tiny-tree.fake';
import { CodeMap } from '../shared/code-map';
import { layOut, type Rect } from '../shared/layout';
import type { Component, Picture } from '../shared/picture';
import { FunctionPictures } from './functions/function-list';
import { Looks } from './looks';

/** Which components a picture shows, what it counts instead, and what it says about code nobody read. */

const STORE = 'packages/core/src/notes/store.ts::FileStore';
const readers = (folder: string, n: number): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      `${folder}/reader${i}.ts`,
      `import { FileStore } from '../packages/core/src/notes/store';\nexport class Reader${i}${folder.toUpperCase()} { constructor(private readonly store: FileStore) {} show(): string { return this.store.read('a'); } }\n`,
    ]),
  );
const many = factsWith({ ...readers('desk', 14), ...readers('shop', 3), 'desk/index.ts': "export { FileStore } from '../packages/core/src/notes/store';\n" });

/** Beside the readers a class that uses two components of one picture. */
const withBoth = factsWith({
  ...readers('desk', 14),
  'packages/view/src/list/list.ts': "import type { Store } from '@core/notes/store';\nexport class List { constructor(private readonly store: Store) {} draw(): void {} }\n",
  'desk/both.ts': "import { FileStore } from '../packages/core/src/notes/store';\nimport { List } from '../packages/view/src/list/list';\nexport class Both { constructor(private readonly store: FileStore, private readonly list: List) {} go(): void { this.store.read('a'); this.list.draw(); } }\n",
});

const looksOver = (facts: TreeFacts | null): Looks =>
  new Looks({ code: () => Promise.resolve(facts === null ? null : { commit: 'c', at: '', facts, map: new CodeMap(facts), unread: [] }) });
const change = (...lines: string[]): string => ['# A change', '', '### Architecture change', '', '- verdict: changes', '- why: Because.', '- asks: behaviour; missing: "Something is new about the parts here."', ...lines, '', '<!-- end of pages -->', ''].join('\n');
const names = (list: readonly Component[]): string[] => list.map(({ name }) => name);

async function pictureOf(facts: TreeFacts | null, wanted: string | { readonly id: string }): Promise<Picture> {
  const look = await looksOver(facts).look('r', typeof wanted === 'string' ? { kind: 'change', text: wanted } : { kind: 'component', ...wanted });
  return look?.kind === 'components' ? look.picture : expect.unreachable();
}

describe('the picture of a component', () => {
  it('shows as many neighbours as can be read, and counts all others by folder', async () => {
    const picture = await pictureOf(many, { id: STORE });
    expect(picture.left).toHaveLength(9);
    const left = picture.rest.filter(({ side }) => side === 'left').flatMap((rest) => rest.names.map(({ name }) => name));
    // Drawn or counted, each once: nobody is left out in silence.
    const all = [...names(picture.left), ...left].filter((name) => name.startsWith('Reader'));
    expect(all.sort()).toEqual([...Array.from({ length: 14 }, (_, i) => `Reader${i}DESK`), ...Array.from({ length: 3 }, (_, i) => `Reader${i}SHOP`)].sort());
  });

  it('counts a file that only hands the component on, also where there is room for it', async () => {
    const few = factsWith({ 'desk/index.ts': "export { FileStore } from '../packages/core/src/notes/store';\n" });
    const picture = await pictureOf(few, { id: STORE });
    expect(names(picture.left)).not.toContain('index.ts');
    expect(picture.rest).toEqual([{ side: 'left', folder: 'desk', names: [{ id: 'desk/index.ts', name: 'index.ts', file: 'desk/index.ts' }] }]);
  });

  it('names what is called on the arrow', async () => {
    const picture = await pictureOf(many, { id: STORE });
    expect(picture.links[0]!.ways[0]).toMatchObject({ name: 'read', how: 'member' });
  });

  it('is none when the facts do not have it', async () => {
    await expect(looksOver(many).look('r', { kind: 'component', id: 'a.ts::Gone' })).resolves.toBeNull();
    await expect(looksOver(null).look('r', { kind: 'component', id: STORE })).resolves.toBeNull();
  });
});

describe('a project whose sides are called the same in the code', () => {
  const sides = factsWith({
    'docs/architecture/parts-of-code.yaml': 'parts:\n  window side: plugin/renderer\n  main side: plugin/main\n  picking rules: plugin/shared\n',
    'plugin/main/index.ts': "import { pickDaily } from '../shared/pick';\nconst plugin = { activate: (): number => pickDaily() };\nexport default plugin;\n",
    'plugin/renderer/index.ts': "import { pickDaily } from '../shared/pick';\nconst plugin = { activate: (): number => pickDaily() };\nexport default plugin;\n",
    'plugin/shared/pick.ts': 'export function pickDaily(): number { return 3; }\n',
  });

  it('calls them and their groups as the project calls its parts', async () => {
    const { middle, left } = await pictureOf(sides, { id: 'plugin/shared/pick.ts::pickDaily' });
    expect(middle.map(({ label, folder }) => [label, folder])).toEqual([['pickDaily', 'picking rules']]);
    expect(left.map(({ name, label, folder }) => [name, label, folder]).sort()).toEqual([['plugin', 'main side', 'main side'], ['plugin', 'window side', 'window side']]);
    await expect(looksOver(sides).search('r', 'main s')).resolves.toEqual([{ id: 'plugin/main/index.ts::plugin', name: 'main side', file: 'plugin/main/index.ts' }]);
    // Accents aside, as Search compares.
    await expect(looksOver(sides).search('r', 'máin s')).resolves.toHaveLength(1);
  });

  it('takes the one of two that a planned connection names by its file', async () => {
    const { middle } = await pictureOf(sides, change('- new: Log in plugin/shared; decides: when; not: what', '- edge: plugin in plugin/main/index.ts -> Log: add'));
    expect(middle.map(({ label }) => label).sort()).toEqual(['Log', 'main side']);
  });

  it('knows the pages of the architecture, whether or not a function has a picture', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'looks-'));
    try {
      await mkdir(path.join(root, 'docs/architecture/parts'), { recursive: true });
      await writeFile(path.join(root, 'docs/architecture/README.md'), '# Revisit: architecture\n');
      await writeFile(path.join(root, 'docs/architecture/parts/a.md'), '# A\n');
      const none = { system: null, groups: [], strays: [], unread: 0, files: new Set<string>(), pages: new Map<string, string>() };
      const looks = new Looks({ code: () => Promise.resolve({ commit: 'c', at: '', facts: sides, map: new CodeMap(sides), unread: [] }) }, new FunctionPictures(() => Promise.resolve(none)));
      expect((await looks.list(root))?.pages).toEqual([{ path: 'docs/architecture/README.md', title: 'Revisit: architecture' }, { path: 'docs/architecture/parts/a.md', title: 'A' }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('a channel between the window and the main process', () => {
  const facts = factsWith({
    'app/preload.ts': "import { contextBridge, ipcRenderer } from 'electron';\ncontextBridge.exposeInMainWorld('tiny', { save: () => ipcRenderer.invoke('note:save') });\n",
    'app/api.ts': 'export interface Api { save(): Promise<void> }\ndeclare global { interface Window { tiny: Api } }\n',
    'app/editor.ts': 'export class Editor { save(): void { void window.tiny.save(); } }\n',
    'electron/ipc.ts': "import { ipcMain } from 'electron';\nimport { FileStore } from '../packages/core/src/notes/store';\nexport function register(store: FileStore): void {\n  ipcMain.handle('note:save', () => store.read('a'));\n}\n",
  });

  it('goes from who asks to who answers, and changes with the member that answers', async () => {
    const { middle, left, right, links, rest } = await pictureOf(facts, change('- change: FileStore.read: other'));
    expect([names(left), names(middle), names(right)]).toEqual([['Editor', 'list'], ['FileStore'], []]);
    expect(links.find(({ from }) => from === 'app/editor.ts::Editor')!.ways).toEqual([{ name: 'note:save', how: 'channel', via: null, mark: 'changes' }]);
    // The function that registers the answer is counted: its call is the channel itself.
    expect(rest.flatMap((one) => one.names.map(({ name }) => name))).toEqual(['register']);
  });
});

describe('the picture of a change', () => {
  const text = change('- new: Memory in packages/core/src/notes; decides: how long; not: what', '- edge: FileStore -> Memory: recall', '- change: FileStore.read: asks the memory first', '- change: Nowhere: other');

  it('tells what is planned from what changes and from what was not found', async () => {
    const { middle, links } = await pictureOf(many, text);
    expect(Object.fromEntries(middle.map(({ name, standing, mark }) => [name, [standing, mark]]))).toEqual({ FileStore: ['code', 'changes'], Memory: ['planned', 'new'], Nowhere: ['not_found', 'changes'] });
    expect(links.find(({ to }) => to === '?Memory')).toMatchObject({ from: STORE, planned: true });
    expect(links.find(({ to, planned }) => to === STORE && !planned)!.ways[0]).toMatchObject({ name: 'read', mark: 'changes' });
  });

  it('shows a new component as built once the code has it', async () => {
    const built = factsWith({ 'packages/core/src/notes/memory.ts': 'export class Memory { recall(): void {} }\n' });
    expect((await pictureOf(built, text)).middle.find(({ name }) => name === 'Memory')).toMatchObject({ standing: 'code', mark: 'new' });
  });

  it('says of every component that nobody read the code, the planned one included', async () => {
    const { middle, left, right, rest } = await pictureOf(null, text);
    expect(new Set(middle.map(({ standing }) => standing))).toEqual(new Set(['unread']));
    expect([left, right, rest]).toEqual([[], [], []]);
  });
});

describe('the layout', () => {
  const sizes = { box: () => 52, label: () => 48, title: () => 34 };
  const isOver = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it.each([500, 1400])('keeps boxes and labels apart in %i px', async (room) => {
    const lines = ['- new: Memory in packages/core/src/notes; decides: how long; not: what', '- edge: List -> Memory: recall', '- edge: Memory -> FileStore: load', '- edge: Reader0DESK -> List: draw', '- change: FileStore.read: other', '- change: List: other', '- change: Reader1DESK: other'];
    const picture = await pictureOf(withBoth, change(...lines));
    expect(picture.links.filter(({ from }) => from === 'desk/both.ts::Both')).toHaveLength(2);
    const { boxes, links } = layOut(picture, room, sizes);
    const all = [...boxes.values(), ...links.map(({ label }) => label)];
    expect(links.length).toBeGreaterThan(8);
    expect(all.flatMap((one, i) => all.slice(i + 1).filter((other) => isOver(one, other)))).toEqual([]);
  });
});
