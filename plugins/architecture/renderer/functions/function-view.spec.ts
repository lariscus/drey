// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addTexts, fakePluginApi } from '../../../../test-support/plugin-host/plugin-api';
import type { Block, Connection, FunctionPicture, WayStep } from '../../shared/functions/function-picture';
import type { Functions } from '../../shared/messages';
import texts from '../../strings.en.json';
import type { Requests } from '../requests';
import { ArchitectureView } from '../view';

/** The picture of a function on screen: what is not proven says so at its step, and each place in the code opens at its line. */

const block = (name: string, row: number): Block => ({ name, lane: 0, row, standing: 'code', decides: '', doesNotDecide: '', kind: 'class', at: { file: `src/${name}.ts`, line: 3 }, lines: 9, members: [], listeners: [], outside: { uses: [], usedBy: [] }, docLine: 0 });
const between: Connection = { id: 'c', from: 'Editor', to: 'Notes', label: 'note:save', member: 'save', reach: 'ipc', via: '', calls: [{ member: 'send', at: { file: 'src/Editor.ts', line: 7 }, oneOf: 1 }], target: { file: 'src/Notes.ts', line: 5 }, shape: '() => void', over: [], back: { name: 'void', fields: [] }, sentence: '', docLine: 0 };
const step = (more: Partial<WayStep>): WayStep => ({ does: 'x', from: 'Editor', member: 'send', to: 'Notes', name: 'note:save', proof: 'proven', why: null, other: '', connection: 'c', at: { file: 'src/Editor.ts', line: 7 }, ...more });
const PICTURE: FunctionPicture = {
  id: 'save', name: 'Save', group: 'Saving', sentence: 'It is saved.', page: null, leftOut: [],
  lanes: [{ title: 'Window', folder: 'src', column: 0 }],
  blocks: [block('Editor', 0), block('Notes', 1)],
  connections: [between],
  pairs: [{ from: 'Editor', to: 'Notes', connections: ['c'], onWay: true, onMainWay: true }],
  way: [step({ does: 'It is sent.' }), step({ does: 'It is locked.', name: 'lock', proof: 'open', why: 'no_call', other: 'lock', connection: null, at: null })],
  sideWays: [],
};
const LISTED: Functions = { system: 'Tiny', wrong: [], pages: [], groups: [{ file: 'g', name: 'Saving', wrong: [], rows: [{ id: 'save', name: 'Save', sentence: 'It is saved.', open: 1, partly: 0, wrong: [] }] }] };

const open = vi.fn(async () => undefined);

async function shown(functions: Functions): Promise<HTMLElement> {
  const { api } = fakePluginApi({ ui: { switchView: () => undefined }, documents: { open } });
  const requests = {
    projects: async () => [{ root: 'C:/p', name: 'p', folders: [{ vaultId: 'v', path: 'src' }] }],
    state: async () => ({ head: 'c1', hasCode: true, files: 2, took: 1, read: { commit: 'c1', at: '2026-01-01T10:00:00Z', gaps: [], notSought: [], edited: ['src/Notes.ts'] } }),
    functions: async () => functions,
    look: async () => ({ kind: 'function', picture: PICTURE, change: null }),
  };
  const view = new ArchitectureView(api, requests as unknown as Requests, () => undefined);
  document.body.replaceChildren(view.element);
  view.resize({ width: 1400, height: 800 });
  view.open();
  await new Promise((done) => setTimeout(done));
  return view.element;
}
const text = (root: HTMLElement, selector: string): string[] => [...root.querySelectorAll(selector)].map((node) => node.textContent ?? '');

beforeEach(() => {
  addTexts('architecture', texts);
  open.mockClear();
});

describe('the picture of a function', () => {
  it('says at its step what the code does not have, and numbers only what is there', async () => {
    const root = await shown(LISTED);
    expect(text(root, '.function-step-why')).toEqual(['Not found in the code. Editor does not call lock of Notes, as far as the code can be traced.']);
    expect(text(root, '.function-canvas .function-number')).toEqual(['1']);
    expect(text(root, '.architecture-trouble')).toEqual(['1 step not found in the code']);
    expect(text(root, '.architecture-trail strong')).toEqual(['Save']);
  });

  it('shows both sides of a line, opens the code at its line, and marks a file that differs from the commit', async () => {
    const root = await shown(LISTED);
    root.querySelector<HTMLElement>('.function-label')!.click();
    const places = [...root.querySelectorAll<HTMLElement>('.function-place')];
    expect(places.map((node) => node.textContent)).toEqual(['Editor.ts:7', 'Notes.ts:5']);
    expect(places.map((node) => node.querySelector('svg') !== null)).toEqual([false, true]);
    expect(text(root, '.architecture-status')[0]).toContain('1 file differs in your folder');

    places[0]!.click();
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('Editor.ts', 7, { vaultId: 'v' }));
  });

  it('is replaced by a plain sentence in a project nobody described, which leads to the search', async () => {
    const root = await shown({ system: null, groups: [], wrong: [], pages: [{ path: 'docs/architecture/README.md', title: 'Revisit: architecture' }] });
    const side = root.querySelector('.architecture-side')!.textContent;
    expect(side).toContain('Revisit: architecture');
    expect(side).toContain('No function has a picture yet.');
    expect(root.querySelector('.architecture-stage')!.textContent).toContain('No function of this project has a picture yet');
    root.querySelector<HTMLElement>('.architecture-stage button')!.click();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Find a component');
  });
});
