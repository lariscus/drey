import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { factsWith } from '../../../../packages/code-facts/src/tiny-tree.fake';
import { CodeMap } from '../../shared/code-map';
import { readGroup, readPicture, readSystem } from '../../shared/functions/choice';
import type { FunctionPicture } from '../../shared/functions/function-picture';
import type { ReadCode } from '../readings';
import { readable, readChoices, type Choices } from './choice-files';
import { FunctionPictures } from './function-list';

/** What the code says to a written picture: which steps it proves, and how it says that one is not there. */

const facts = factsWith({
  'app/preload.ts': "import { contextBridge, ipcRenderer } from 'electron';\ncontextBridge.exposeInMainWorld('tiny', { save: () => ipcRenderer.invoke('note:save'), load: () => ipcRenderer.invoke('note:load'), time: () => ipcRenderer.invoke('note:time') });\n",
  'app/api.ts': 'export interface Api { save(): Promise<void>; load(): Promise<void>; time(): Promise<number> }\ndeclare global { interface Window { tiny: Api } }\n',
  'app/editor.ts': 'export class Editor {\n  save(): void { this.send(); }\n  load(): void { void window.tiny.load(); }\n  private send(): void { void window.tiny.save(); }\n  time(): void { void window.tiny.time(); }\n}\n',
  'electron/clock.ts': "import { ipcMain } from 'electron';\nexport class Clock {\n  constructor() { ipcMain.handle('note:time', () => Date.now()); }\n}\nexport class Tower {\n  build(): Clock { return new Clock(); }\n}\n",
  'electron/ipc.ts': "import { ipcMain } from 'electron';\nimport type { Notes } from './notes';\nexport function register(notes: Notes): void {\n  ipcMain.handle('note:save', async () => { const done = await notes.save(); return done; });\n  ipcMain.handle('note:load', () => ({ at: Date.now() }));\n}\n",
  'electron/notes.ts': "export interface Ports { readonly replace: (text: string) => void }\nexport class Notes {\n  private readonly hooks: (() => void)[] = [];\n  constructor(private readonly ports: Ports) {}\n  onSaved(hook: () => void): void { this.hooks.push(hook); }\n  save(): boolean { this.write(); this.tell(); return true; }\n  private write(): void { this.ports.replace('a'); }\n  tell(): void { for (const hook of this.hooks) { hook(); } }\n}\n",
  'electron/files.ts': 'export function writeFile(text: string): void {}\n',
  'electron/start.ts': "import { writeFile } from './files';\nimport { Notes } from './notes';\nexport const notes = new Notes({ replace: writeFile });\n",
  'plugins/words/main.ts': "import type { Notes } from '../../electron/notes';\nexport function start(notes: Notes): void { notes.onSaved(() => undefined); }\n",
});
const code: ReadCode = { commit: 'c', at: '', facts, map: new CodeMap(facts), unread: [] };

const inside = (block: string, method: string): object => ({ does: 'x', block, method });
const call = (from: string, member: string, to: string, name: string): object => ({ does: 'x', from, in: member, to, name });
const LANES = [
  { title: 'Window', folder: 'app', column: 0, blocks: ['Editor'] },
  { title: 'Main', folder: 'electron', column: 1, blocks: ['Notes', 'writeFile'] },
  { title: 'Plugins', folder: 'plugins', column: 2, blocks: ['Plugins'] },
];
const written = (more: object): string => JSON.stringify({ name: 'Save', page: 'save.md', sentence: 'It is saved.', way: [], lanes: LANES, ...more });

function choicesOf(picture: string, group: object = {}): Choices {
  const file = 'docs/save.picture.json';
  const choice = readGroup(JSON.stringify({ group: 'Saving', pictures: ['save'], ...group }));
  return { system: null, groups: [{ file: 'docs/saving.pictures.json', choice, pictures: [{ file, choice: readPicture(picture) }] }], strays: [], unread: 0, files: new Set(['docs/save.md']), pages: new Map([['docs/save.md', '# Save\n\nThe `Notes` keep it, over `note:save`.\n']]) };
}

async function drawn(more: object): Promise<FunctionPicture> {
  const pictures = new FunctionPictures(() => Promise.resolve(choicesOf(written(more))));
  return (await pictures.picture('r', code, 'docs/save.picture.json'))!;
}
const proofs = ({ way }: FunctionPicture): string[] => way.map(({ proof, why, other, at }) => [proof, why ?? '', other, at === null ? '' : `${at.file}:${at.line}`].join(' ').replace(/ +/g, ' ').trim());

describe('the steps of a function', () => {
  it('are proven from private members, channels, functions that are handed in and plugins that listen', async () => {
    const picture = await drawn({
      way: [inside('Editor', 'send'), call('Editor', 'send', 'Notes', 'note:save'), call('Notes', 'write', 'writeFile', 'replace'), call('Notes', 'tell', 'Plugins', 'onSaved')],
    });
    expect(proofs(picture)).toEqual(['proven app/editor.ts:4', 'proven app/editor.ts:4', 'proven electron/notes.ts:7', 'proven electron/notes.ts:8']);
    expect(picture.connections.map(({ from, to, label, reach }) => `${from} ${to} ${label} ${reach}`)).toEqual(['Notes writeFile replace handed_in', 'Editor Notes note:save ipc', 'Notes Plugins onSaved registered']);
    expect(picture.blocks.find(({ name }) => name === 'Plugins')!.listeners.map(({ name }) => name)).toEqual(['words']);
    expect(picture.page).toBe('docs/save.md');
  });

  it('say what is missing where the code does not have them as they are written', async () => {
    const way = [call('Editor', 'save', 'Notes', 'note:save'), call('Editor', 'load', 'Notes', 'note:load'), call('Notes', 'save', 'Editor', 'load'), inside('Notes', 'wipe'), inside('Gone', 'save')];
    const lanes = [...LANES, { title: 'More', folder: 'electron', column: 3, blocks: ['Gone'] }];
    const picture = await drawn({ way, lanes });
    expect(proofs(picture)).toEqual(['partly other_member send app/editor.ts:4', 'partly asks_only register app/editor.ts:3', 'open no_call load', 'open no_member wipe', 'open no_component Gone']);
    expect(picture.blocks.find(({ name }) => name === 'Gone')!.standing).toBe('missing');
  });

  it('are not proven by a channel function that is only handed on, and one that several can answer is one of them', async () => {
    const handed = factsWith({
      'app/api.ts': 'export interface Api { save(): Promise<void> }\ndeclare global { interface Window { tiny: Api } }\n',
      'app/preload.ts': "import { contextBridge, ipcRenderer } from 'electron';\ncontextBridge.exposeInMainWorld('tiny', { save: () => ipcRenderer.invoke('note:save') });\n",
      'app/editor.ts': 'export class Editor {\n  hand(): object { return { later: window.tiny.save }; }\n  save(): void { void window.tiny.save(); }\n}\n',
      'electron/notes.ts': 'export class Notes { save(): boolean { return true; } }\nexport class Quick extends Notes { save(): boolean { return false; } }\n',
      'electron/ipc.ts': "import { ipcMain } from 'electron';\nimport type { Notes } from './notes';\nexport function register(notes: Notes): void {\n  ipcMain.handle('note:save', () => notes.save());\n}\n",
    });
    const lanes = [LANES[0], { ...LANES[1], blocks: ['Notes'] }];
    const pictures = new FunctionPictures(() => Promise.resolve(choicesOf(written({ way: [call('Editor', 'hand', 'Notes', 'note:save'), call('Editor', 'save', 'Notes', 'note:save')], lanes }))));
    const picture = await pictures.picture('r', { ...code, facts: handed, map: new CodeMap(handed) }, 'docs/save.picture.json');
    expect(proofs(picture!)).toEqual(['partly other_member save app/editor.ts:3', 'partly one_of 2 app/editor.ts:3']);
    expect(picture!.connections.map(({ calls }) => calls.length)).toEqual([1]);
  });

  it('are asked again when git gave no answer, and the list says so', async () => {
    let asked = 0;
    const pictures = new FunctionPictures((root, commit) => ((asked += 1), readChoices(root, commit)));
    const gone = path.join(__dirname, 'no-such-folder');
    expect((await pictures.list(gone, code)).wrong[0]).toContain('Git did not give all files');
    expect((await pictures.list(gone, code)).isUnknown).toBe(true);
    expect(asked).toBe(2);
  });

  it('lead to no place in a page that is too long to be read, and the list names it', async () => {
    const choices = { ...choicesOf(written({ way: [inside('Notes', 'wipe')] })), ...readable(new Map([['docs/save.md', `# Save\n${'x'.repeat(400_000)}`], ['docs/other.md', '# Other\n']])) };
    expect(choices.pages).toEqual(new Map([['docs/save.md', ''], ['docs/other.md', '# Other\n']]));
    expect((await new FunctionPictures(() => Promise.resolve(choices)).list('r', code)).wrong).toEqual(['docs/save.md is too long to be read, so no step leads to its place there']);
  });

  it('can create a component or meet its constructor at a channel, and the picture can go to the window', async () => {
    const picture = await drawn({ way: [call('Editor', 'time', 'Clock', 'note:time'), call('Tower', 'build', 'Clock', 'constructor')], lanes: [...LANES, { title: 'More', folder: 'electron', column: 3, blocks: ['Clock', 'Tower'] }] });
    expect(proofs(picture)).toEqual(['proven app/editor.ts:5', 'proven electron/clock.ts:6']);
    expect(structuredClone(picture)).toEqual(picture);
  });

  it('are counted in the list, which also names what fits nothing', async () => {
    const choices = choicesOf(written({ way: [inside('Notes', 'wipe')] }), { sentences: { 'note:save': 'x', gone: 'x' }, blocks: { Nobody: { decides: 'x' } } });
    const { groups } = await new FunctionPictures(() => Promise.resolve(choices)).list('r', code);
    expect(groups[0]!.rows[0]).toMatchObject({ name: 'Save', open: 1, partly: 0, wrong: [] });
    expect(groups[0]!.wrong).toEqual(['blocks.Nobody: no picture of this group shows it', 'sentences.gone: no connection has this label']);
  });
});

describe('the files of the pictures', () => {
  it('name every fault instead of leaving something out', () => {
    expect(readPicture('{ "name": ')).toMatchObject({ value: null, faults: [expect.stringContaining('This is no JSON')] });
    expect(readPicture(written({ sideWay: [], way: [{ does: 'x', from: 'Editor' }] })).faults).toEqual(['The file has the unknown field "sideWay"', 'way[1].in is missing', 'way[1].to is missing', 'way[1].name is missing']);
    expect(readPicture(written({ way: [inside('Nobody', 'a')], lanes: [...LANES, { title: 'x', folder: 'x', column: 0, blocks: ['Editor'] }] })).faults).toEqual(['Editor stands in the lanes twice', 'Two components stand in column 0, row 1', 'A step names Nobody, which stands in no lane']);
  });

  it('of Drey keep the form, and their pages are there', () => {
    const folder = path.join(__dirname, '..', '..', '..', '..', 'docs', 'architecture');
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.pictures?\.json$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(path.join(folder, file), 'utf8');
      const read = file.endsWith('.pictures.json') ? readGroup(text) : path.basename(file) === 'system.picture.json' ? readSystem(text) : readPicture(text);
      expect([file, read.faults]).toEqual([file, []]);
      const page = read.value !== null && 'way' in read.value ? path.join(folder, path.dirname(file), read.value.page) : folder;
      expect([page, existsSync(page)]).toEqual([page, true]);
    }
  });
});
