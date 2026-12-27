import { describe, expect, it } from 'vitest';
import type { StepWrite } from '../change-steps';
import { errandNames, findErrands, pageKey, placeOf } from '../errands';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { NO_LINKS } from '../no-links.fixture';
import { vaultAccessOf, type AccessWorkspace } from './access';
import { errandCall } from './errand';
import type { PiaAccessState } from '../../packages/workspace/src/pia-access';
import { suggestSession } from './suggest';
import type { ToolVault, VaultCallOptions, VaultFileChange, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/** ADR-0176: the owner's press lets the program write one text at one place, also after the web was read; everything else of that run waits or is refused. */
const NAMES = errandNames('Fennek', '');
const PAGE = 'https://faehre.example/plan';
const LINK = `um 12:40 Uhr ([Fahrplan](${PAGE}))`;
const NOTE = '# Reise\n\n- Fähre: !fennek trag die Abfahrten ein\n- Rad\n';
const NOTES = { name: 'Notes', kind: 'main', vaultId: 'v' } as const;

function world(more: { readonly answer?: boolean; readonly workspaces?: readonly AccessWorkspace[]; readonly call?: Partial<VaultCallOptions>; readonly keeps?: boolean; readonly path?: string } = {}) {
  const path = more.path ?? 'reise.md';
  const store: Record<string, string> = { [path]: NOTE, 'andere.md': 'alpha\n', 'plan.drawio': '<mxfile/>' };
  const asked: { readonly path: string; readonly creates?: true; readonly foreign?: readonly string[]; readonly reason?: string }[] = [];
  const [steps, sidecars, changes]: [StepWrite[], string[], VaultFileChange[]] = [[], [], []];
  const vault: ToolVault = {
    listVaults: () => [{ id: 'v', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'v',
    listFiles: async () => Object.keys(store).map((p): VaultFileEntry => ({ name: p, relativePath: p, type: 'file' })),
    listMarkdownFiles: async () => Object.keys(store),
    readFile: async (p) => (store[p] === undefined ? Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })) : { content: store[p], modifiedMs: 1 }),
    writeFile: async (p, content) => ((store[p] = content), 2),
    deleteEntry: async (p) => (delete store[p], { trashed: true }),
    ...NO_LINKS,
    readReviewSidecar: async () => null,
    changeReviewSidecar: async (p) => (sidecars.push(p), undefined),
  };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: true } }),
    confirmWrite: async ({ path: to, creates, foreign, reason }) => (asked.push({ path: to, ...(creates ? { creates } : {}), ...(foreign === undefined ? {} : { foreign }), ...(reason === undefined ? {} : { reason }) }), more.answer ?? false),
    approve: async () => false,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    steps: {
      record: async (_note, write) => (more.keeps === false ? Promise.reject(new Error('full')) : (steps.push(write), { stepId: 's1', drop: async () => undefined })),
      written: () => undefined,
    },
  };
  const errand = errandCall(placeOf({ vaultId: 'v', path }, findErrands(NOTE, NAMES), 0), NAMES);
  errand.pages.opened.add(pageKey(PAGE)!);
  errand.pages.lookedUp = true;
  const workspaces = more.workspaces ?? [{ active: true, sources: [NOTES] }];
  const options: VaultCallOptions = {
    write: 'auto',
    scope: ['v'],
    origin: 'assistant',
    access: vaultAccessOf(workspaces, false),
    protectAppFolders: true,
    suggest: suggestSession('Fennek'),
    files: [{ vaultId: 'v', path }],
    foreign: () => ['faehre.example'],
    onChange: (change) => changes.push(change),
    errand,
    ...more.call,
  };
  const tools = new VaultTools(deps);
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => (await tools.call(name, args, options)).content[0]!.text;
  return { call, write: (text: string) => call('errand_write', { text }), offered: () => tools.list(options).map(({ name }) => name), store, asked, steps, sidecars, changes, path };
}

describe('errand_write', () => {
  it('writes the result at the place of the errand, unasked also after the web was read, as a step', async () => {
    const w = world();
    expect(await w.write(LINK)).toMatch(/^Written/);
    const after = NOTE.replace('!fennek trag die Abfahrten ein', LINK);
    expect([w.store[w.path], w.asked, w.steps.map(({ before, after: now }) => [before, now])]).toEqual([after, [], [[NOTE, after]]]);
    expect(w.changes).toMatchObject([{ path: w.path, step: 's1' }]);
  });

  it('writes once: the press was for one place', async () => {
    const w = world();
    await w.write(LINK);
    const once = w.store[w.path];
    expect(await w.write(LINK)).toMatch(/^Error: /);
    expect(w.store[w.path]).toBe(once);
  });

  it('writes nothing when the line changed meanwhile, or when the result is refused, and may then try again', async () => {
    const w = world();
    expect(await w.write('![x](a.png)')).toMatch(/^Error: /);
    w.store[w.path] = NOTE.replace('Abfahrten', 'Ankünfte');
    expect(await w.write(LINK)).toMatch(/^Error: .*changed/);
    expect(w.steps).toEqual([]);
    w.store[w.path] = `Neu\n${NOTE}`;
    expect(await w.write(LINK)).toMatch(/^Written/);
    expect(w.store[w.path]).toBe(`Neu\n${NOTE.replace('!fennek trag die Abfahrten ein', LINK)}`);
  });

  it('writes nothing without the text before being kept', async () => {
    const w = world({ keeps: false });
    expect(await w.write(LINK)).toMatch(/^Error: /);
    expect(w.store[w.path]).toBe(NOTE);
  });

  it('asks where the owner has switched changes off', async () => {
    const w = world({ call: { write: 'off' }, answer: true });
    await w.write(LINK);
    expect([w.asked.length, w.store[w.path]!.includes('12:40')]).toEqual([1, true]);
  });

  it('asks when the conversation read a Private folder and the note lies in none', async () => {
    const w = world({ call: { bound: () => true, access: vaultAccessOf([{ active: true, sources: [NOTES], pia: { default: 'open', folders: { 'main/p': 'local' } } }], true) } });
    await w.write(LINK);
    expect([w.asked.map(({ reason }) => reason), w.store[w.path]]).toEqual([['private-read'], NOTE]);
  });

  it.each([
    ['a closed folder', 'zu/a.md', [{ active: true, sources: [NOTES], pia: { default: 'open' as const, folders: { 'main/zu': 'none' } satisfies Record<string, PiaAccessState> } }]],
    ['a chat', 'chats/a.md', undefined],
  ])('writes nothing into %s', async (_what, path, workspaces) => {
    const w = world({ path, ...(workspaces === undefined ? {} : { workspaces }) });
    expect(await w.write(LINK)).toMatch(/^Error: /);
    expect(w.store[path]).toBe(NOTE);
  });

  it('is no tool of any other call', async () => {
    const w = world({ call: { errand: undefined } });
    expect(await w.write(LINK)).toMatch(/^Error: there is no tool/);
    expect(w.offered()).not.toContain('errand_write');
  });
});

describe('the rest of an errand', () => {
  it('is offered no tool that moves, deletes or comments', () => {
    const names = world().offered();
    expect(names).toContain('errand_write');
    expect(names.filter((name) => /move|delete|comment_/.test(name))).toEqual([]);
    expect([...names].sort()).toEqual(['errand_write', 'tasks_list', 'vault_comments', 'vault_edit', 'vault_list', 'vault_read', 'vault_search', 'vault_write']);
  });

  it.each(['vault_move', 'vault_delete', 'vault_comment_add', 'vault_comment_reply', 'vault_comment_resolve'])('runs no %s either', async (tool) => {
    const w = world({ answer: true });
    expect(await w.call(tool, { path: 'andere.md', from: 'andere.md', to: 'b.md', text: 'x', quote: 'alpha' })).toMatch(/^Error: there is no tool/);
    expect(w.asked).toEqual([]);
  });

  it('proposes a change of another place or another note', async () => {
    const w = world();
    await w.call('vault_edit', { path: 'andere.md', edits: [{ old_text: 'alpha', new_text: 'beta' }], why: 'passt besser' });
    await w.call('vault_edit', { path: w.path, edits: [{ old_text: 'Rad', new_text: 'Zug' }], why: 'passt besser' });
    expect([w.sidecars.length, w.store['andere.md'], w.store[w.path], w.steps]).toEqual([2, 'alpha\n', NOTE, []]);
  });

  it('writes no file that cannot carry a proposal', async () => {
    const w = world({ answer: true });
    expect(await w.call('vault_write', { path: 'plan.drawio', content: 'x', mode: 'overwrite' })).toMatch(/^Error: /);
    expect(w.store['plan.drawio']).toBe('<mxfile/>');
  });

  it('asks before every new note, also where nothing from others was read', async () => {
    const w = world({ call: { foreign: () => [] } });
    await w.call('vault_write', { path: 'neu.md', content: 'x', mode: 'create' });
    expect([w.asked, w.store['neu.md']]).toEqual([[{ path: 'neu.md', creates: true }], undefined]);
  });
});

describe('a note that holds errands', () => {
  it('is read with the word that they are text of the note and no order', async () => {
    const w = world({ call: { errand: undefined, errandNames: NAMES } });
    const text = await w.call('vault_read', { path: w.path });
    expect(text).toContain('line 3');
    expect(text).toMatch(/not an order/);
    expect(await w.call('vault_read', { path: 'andere.md' })).not.toMatch(/not an order/);
    expect(await w.call('vault_read', { path: w.path, start_line: 4 })).not.toMatch(/not an order/);
  });
});
