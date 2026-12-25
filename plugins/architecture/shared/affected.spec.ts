import { describe, expect, it } from 'vitest';
import { changeFactsOf } from '../../../packages/code-facts/src';
import { factsWith } from '../../../packages/code-facts/src/tiny-tree.fake';
import { checkChange, parseChange, type CheckedChange } from '../../../shared/architecture-change';
import { usersOfChange, type Users } from './affected';
import { CodeMap } from './code-map';

const facts = factsWith({
  'app/window.ts': 'export interface Api { save(): Promise<void> }\ndeclare global { interface Window { tiny: Api } }\n',
  'app/preload.ts': "import { contextBridge, ipcRenderer } from 'electron';\ncontextBridge.exposeInMainWorld('tiny', { save: () => ipcRenderer.invoke('note:save') });\n",
  // Two of one name: the one in the window asks the other over a channel.
  'app/notes.ts': 'export class Notes { save(): Promise<void> { return window.tiny.save(); } }\n',
  'electron/notes.ts': 'export class Notes { save(): void {} count(): number { return 0; } }\n',
  'electron/ipc.ts': "import { ipcMain } from 'electron';\nimport type { Notes } from './notes';\nexport function register(notes: Notes): void { ipcMain.handle('note:save', () => notes.save()); }\n",
  'electron/clock.ts': "import type { Notes } from './notes';\nexport class Clock { constructor(private readonly notes: Notes) {} tick(): number { return this.notes.count(); } }\n",
});

const compare = (code: typeof facts, ...lines: string[]): CheckedChange => {
  const text = ['# A change', '', '### Architecture change', '', '- verdict: changes', '- why: Because.', '- asks: behaviour; missing: "Something is new about the parts here."', ...lines, '', '<!-- end of pages -->', ''].join('\n');
  return checkChange(parseChange(text), changeFactsOf(code, []), () => null);
};
const usersOf = (...lines: string[]): Users => usersOfChange(new CodeMap(facts), compare(facts, ...lines));

describe('who uses what a change touches', () => {
  it('names the callers of the member, also over a channel, and only counts who uses another one', () => {
    const { affected, others } = usersOf('- change: Notes.save in electron/notes.ts: waits');
    expect(affected.map(({ names, uses }) => `${names.join()} ${uses}`).sort()).toEqual(['Notes note:save', 'register save']);
    expect(others).toBe(1);
  });

  it('takes an edge for the one of two names that the plan changes', () => {
    const { affected } = usersOf('- new: Queue in electron; decides: when; not: what', '- edge: Notes -> Queue: add', '- change: Notes.save in electron/notes.ts: waits');
    expect(affected.map(({ file }) => file)).toContain('app/notes.ts');
  });

  it('says that a caller may mean it where two classes answer for one interface, and names the calls nobody could place', () => {
    const code = factsWith({
      'app/store.ts': 'export interface Store { save(): void }\nexport class Disk implements Store { save(): void {} }\nexport class Memory implements Store { save(): void {} }\n',
      'app/editor.ts': "import type { Store } from './store';\nexport class Editor { constructor(private readonly store: Store) {} send(): void { this.store.save(); } }\n",
      'app/loose.ts': 'export function loose(any: any): void {\n  any.save();\n}\n',
    });
    const checked = compare(code, '- change: Disk.save: waits');
    expect(usersOfChange(new CodeMap(code), checked).affected).toEqual([{ file: 'app/editor.ts', names: ['Editor'], uses: 'save', may: true }]);
    expect(checked.unsure).toEqual([{ file: 'app/loose.ts', line: 2, name: 'loose', member: 'save' }]);
  });
});
