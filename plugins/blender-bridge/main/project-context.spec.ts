import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import { DEFAULT_PROJECT } from '../shared/project-file';
import { ProjectContext, type ReadVerdict } from './project-context';

let vault = '';
beforeEach(() => {
  vault = mkdtempSync(path.join(os.tmpdir(), 'drey-blender-project-'));
  mkdirSync(path.join(vault, '.drey'));
  writeFileSync(path.join(vault, '.drey', 'blender.md'), '---\nscene: Room\nport: 9999\n---\nPrivate notes.');
});
afterEach(() => rmSync(vault, { recursive: true, force: true }));

async function context(judgeRead: MainPluginContext['vault']['judgeRead'], landingOf: MainPluginContext['vault']['landingOf'] = async (file) => file): Promise<ProjectContext> {
  const ctx = {
    config: { get: async () => undefined },
    vault: { listVaults: async () => [{ id: 'v1', active: true }], listAllVaults: async () => [{ id: 'v1', path: vault }, { id: 'v2', path: path.join(vault, 'sub') }], resolveAssetPath: (file: string) => path.join(vault, file), judgeRead, landingOf },
    log: () => undefined,
  } as unknown as MainPluginContext;
  const project = new ProjectContext(ctx);
  await project.refresh();
  return project;
}

describe('ProjectContext: the project file for a turn', () => {
  it('is judged at the read point for the connection, in its vault', async () => {
    const asked: unknown[] = [];
    const project = await context(async (file, opts) => (asked.push([file, opts]), { closed: null, private: opts.mayReadPrivate }));
    expect(await project.projectFor(true)).toMatchObject({ project: { scene: 'Room', body: 'Private notes.' }, closed: false, private: true });
    expect(asked).toEqual([['.drey/blender.md', { vaultId: 'v1', mayReadPrivate: true }]]);
  });

  it('gives a closed one\'s content to no turn, and still connects where it says', async () => {
    const project = await context(async (): Promise<ReadVerdict> => ({ closed: 'Error: private.', private: false }));
    expect(await project.projectFor(false)).toMatchObject({ project: { scene: null, body: '' }, closed: true });
    expect(project.connectorNow().address).toBe('localhost:9999');
  });

  it('is closed when nobody can judge it, and open when there is none', async () => {
    expect((await (await context(() => Promise.reject(new Error('down')))).projectFor(true)).closed).toBe(true);
    rmSync(path.join(vault, '.drey'), { recursive: true });
    expect((await (await context(() => Promise.reject(new Error('down')))).projectFor(true)).closed).toBe(false);
  });

  it('is closed when it has a second name on disk, and so is any other file', async () => {
    const open = async (): Promise<ReadVerdict> => ({ closed: null, private: false });
    const linked = await context(open, () => Promise.reject(new Error('more than one name')));
    expect(await linked.projectFor(true)).toMatchObject({ project: { body: '' }, closed: true });
    expect((await linked.judge({ vaultId: 'v1', path: 'a.py' }, true)).closed).toMatch(/^Error: a\.py has more than one name on disk/);
    expect((await (await context(open)).projectFor(true)).closed).toBe(false);
  });
});

describe('ProjectContext: the scene open in Blender', () => {
  it('is what its file is, in every folder it lies in', async () => {
    const asked: string[] = [];
    const project = await context(async (file, { vaultId }) => (asked.push(`${vaultId}:${file}`), { closed: null, private: vaultId === 'v2' }));
    expect(await project.judgeScene(path.join(vault, 'sub', 'flat.blend'), true)).toEqual({ closed: false, private: true, files: [{ vaultId: 'v1', path: 'sub/flat.blend' }, { vaultId: 'v2', path: 'flat.blend' }] });
    expect(asked).toEqual(['v1:sub/flat.blend', 'v2:flat.blend']);
    expect((await (await context(async () => ({ closed: 'Error: private.', private: false }))).judgeScene(path.join(vault, 'flat.blend'), false)).closed).toBe(true);
  });

  it('is open when it was never saved, or lies in no folder of the owner\'s', async () => {
    const project = await context(() => Promise.reject(new Error('not asked')));
    for (const blend of ['', path.join(os.tmpdir(), 'elsewhere.blend')]) {
      expect(await project.judgeScene(blend, false)).toEqual({ closed: false, private: false, files: [] });
    }
  });
});

it('two renders of one second keep a file each', async () => {
  vi.useFakeTimers({ now: new Date(2026, 4, 3, 10, 0, 0), toFake: ['Date'] });
  try {
    const project = await context(() => Promise.reject(new Error('not asked')));
    const first = project.proofTarget('proof', DEFAULT_PROJECT)!;
    mkdirSync(path.dirname(first.absolute), { recursive: true });
    writeFileSync(first.absolute, 'one');
    expect([first.path, project.proofTarget('proof', DEFAULT_PROJECT)!.path]).toEqual(['proof/proof-20260503-100000.png', 'proof/proof-20260503-100000-2.png']);
  } finally {
    vi.useRealTimers();
  }
});
