import { describe, expect, it } from 'vitest';
import type { TreeFacts } from './facts';
import { factsWith } from './tiny-tree.fake';

const named = ({ channels }: TreeFacts): Record<string, string[]> =>
  Object.fromEntries(Object.entries(channels.named).map(([name, ends]) => [name, ends.map(({ does, file, line }) => `${does} ${file}:${line}`)]));
const unknown = ({ channels }: TreeFacts): string[] => channels.unknown.map(({ does, file, line, written }) => `${does} ${file}:${line} ${written}`);

const NAMES = "export const CH = { save: 'note:save', saved: 'note:saved', load: 'note:load' } as const;\n";
const PRELOAD = "const { ipcRenderer } = require('electron');\nimport { CH } from './names';\nexport const api = {\n  save: () => ipcRenderer.invoke(CH.save),\n  load: () => ipcRenderer.invoke(CH.load),\n  onSaved: (f: () => void) => ipcRenderer.on(CH.saved, f),\n};\n";

describe('the channels between processes', () => {
  it('have their ends by name, also behind a function that hands the name on and a window that is kept somewhere', () => {
    const facts = factsWith({
      'app/names.ts': NAMES,
      'app/preload.ts': PRELOAD,
      'app/main-ipc.ts': "import { ipcMain as main } from 'electron';\nimport { CH } from './names';\nexport class Ipc {\n  start(): void { this.answer(CH.save, () => 1); }\n  private answer(channel: string, f: () => unknown): void { main.handle(channel, f); }\n}\n",
      'app/window.ts': "import { CH } from './names';\nexport function open(win: any, page: any): void {\n  win.webContents.ipc.handle(CH.load, () => 1);\n  page.send(CH.saved);\n  page.send('nobody:hears');\n}\n",
    });
    expect(named(facts)).toEqual({
      'note:load': ['asks app/preload.ts:5', 'answers app/window.ts:3'],
      'note:save': ['answers app/main-ipc.ts:4', 'asks app/preload.ts:4'],
      'note:saved': ['hears app/preload.ts:6', 'tells app/window.ts:4'],
    });
    expect(unknown(facts)).toEqual([]);
  });

  it('stay unknown when the name is no constant or the messaging is handed on', () => {
    const facts = factsWith({
      'app/open.ts': "import { ipcMain } from 'electron';\nimport { register } from 'left';\nexport function listen(id: string, win: any): void {\n  ipcMain.on(`topic:${id}`, () => 1);\n  win.webContents.send(id);\n  register(ipcMain);\n  ipcMain.removeHandler(id);\n}\n",
    });
    expect(named(facts)).toEqual({});
    expect(unknown(facts)).toEqual(['answers app/open.ts:4 `topic:${id}`', 'tells app/open.ts:5 id', 'null app/open.ts:6 ipcMain']);
  });

  it('are not made up from the messaging of anything else', () => {
    const facts = factsWith({ 'app/bus.ts': "import { EventEmitter } from 'node:events';\nexport class Bus { send(name: string): void {} }\nnew EventEmitter().on('data', () => 1);\nnew Bus().send('data');\n" });
    expect(facts.channels).toEqual({ kinds: ['electron-ipc'], named: {}, unknown: [] });
  });
});
