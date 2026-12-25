import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';

const electron = vi.hoisted(() => ({ opened: [] as string[], picked: null as string | null, answer: 1, asked: [] as string[] }));
const spawned = vi.hoisted(() => [] as { program: string; args: readonly string[] }[]);

vi.mock('electron', () => ({
  shell: { openPath: (file: string) => (electron.opened.push(file), Promise.resolve('')), showItemInFolder: () => undefined },
}));
vi.mock('../../../shared/node/open-file', () => ({ openFile: (file: string, openPath: (file: string) => Promise<string>) => openPath(file) }));
vi.mock('node:child_process', () => ({
  spawn: (program: string, args: readonly string[]) => {
    spawned.push({ program, args });
    return { once: (event: string, done: () => void) => (event === 'spawn' ? done() : undefined), unref: () => undefined };
  },
}));

const plugin = (await import('./index')).default;

type Call = (method: string, payload?: unknown) => Promise<unknown>;

let dir: string;
let blender: string;
let evil: string;

/** Activates the main side over `config`, the plugin's configuration the window can write. */
async function activate(config: Record<string, unknown> = {}): Promise<Call> {
  const handlers = new Map<string, (payload: unknown, sender: unknown) => unknown>();
  await plugin.activate({
    app: {
      userRoot: path.join(dir, 'app'),
      ask: (options: { message: string }) => (electron.asked.push(options.message), Promise.resolve(electron.answer)),
      pickFile: () => Promise.resolve(electron.picked === null ? [] : [electron.picked]),
    },
    config: { get: (key: string) => Promise.resolve(config[key]), set: (key: string, value: unknown) => ((config[key] = value), Promise.resolve()) },
    i18n: { t: (key: string, params?: { ext?: string }) => `${key} ${params?.ext ?? ''}`.trim() },
    log: () => undefined,
    ipc: { handle: (method: string, handler: (payload: unknown, sender: unknown) => unknown) => handlers.set(method, handler) },
    vault: { resolveAssetPath: (file: string) => path.join(dir, 'vault', file) },
  } as unknown as MainPluginContext);
  await handlers.get('programs')?.(undefined, {}); // the list is read, or taken over, before the folder may go
  return async (method, payload) => handlers.get(method)!(payload, {});
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'drey-models-'));
  blender = path.join(dir, 'blender.exe');
  evil = path.join(dir, 'evil.exe');
  await writeFile(blender, '');
  await writeFile(evil, '');
  electron.opened.length = 0;
  electron.picked = null;
  electron.answer = 1;
  electron.asked.length = 0;
  spawned.length = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('Open with', () => {
  it('starts the program chosen in the dialog, never one the window names', async () => {
    const call = await activate();
    await expect(call('openWith', { path: 'a.blend', program: evil })).rejects.toThrow('program_missing');
    expect(spawned).toEqual([]);

    electron.picked = blender;
    expect(await call('chooseProgram', { extension: '.blend', program: evil })).toEqual([{ extension: '.blend', program: blender }]);
    await call('openWith', { path: 'a.blend', program: evil });
    expect(spawned).toEqual([{ program: blender, args: [path.join(dir, 'vault', 'a.blend')] }]);
  });

  it('remembers the choice for the next start and forgets it on request', async () => {
    electron.picked = blender;
    await (await activate())('chooseProgram', { extension: 'blend' });
    const next = await activate();
    await next('openWith', { path: 'a.BLEND' });
    expect(spawned).toHaveLength(1);
    expect(await next('removeProgram', { extension: '.blend' })).toEqual([]);
    await expect(next('openWith', { path: 'a.blend' })).rejects.toThrow('program_missing');
  });

  it('leaves the list alone when the dialog is cancelled', async () => {
    const call = await activate();
    expect(await call('chooseProgram', { extension: '.blend' })).toBeNull();
    expect(await call('programs')).toEqual([]);
  });

  it('takes over the programs of an earlier version once, and never reads that list again', async () => {
    const config: Record<string, unknown> = { programs: [{ extension: '.blend', program: blender }] };
    const earlier = await activate(config);
    expect(config['programs']).toBeUndefined();
    expect(await earlier('programs')).toEqual([{ extension: '.blend', program: blender }]);
    const later = await activate({ programs: [{ extension: '.blend', program: evil }] });
    await later('openWith', { path: 'a.blend' });
    expect(spawned.map((call) => call.program)).toEqual([blender]);
  });

  it('takes nothing over a second time when its own file is lost', async () => {
    await activate({ programs: [{ extension: '.blend', program: blender }] });
    await rm(path.join(dir, 'app', 'model-viewer', 'programs.json'));
    const call = await activate({ programs: [{ extension: '.blend', program: evil }] });
    expect(await call('programs')).toEqual([]);
  });

  it('takes nothing over when it cannot mark that it did', async () => {
    await writeFile(path.join(dir, 'app'), 'a file where the folder should be');
    const call = await activate({ programs: [{ extension: '.blend', program: evil }] });
    expect(await call('programs')).toEqual([]);
  });

  it('starts nothing from a list that cannot be read, and does not take the old one over again', async () => {
    await mkdir(path.join(dir, 'app', 'model-viewer'), { recursive: true });
    await writeFile(path.join(dir, 'app', 'model-viewer', 'programs.json'), '{ broken');
    const call = await activate({ programs: [{ extension: '.blend', program: evil }] });
    expect(await call('programs')).toEqual([]);
    expect(await readFile(path.join(dir, 'app', 'model-viewer', 'programs.json'), 'utf8')).toBe('{ broken');
  });
});

describe('Open in default program', () => {
  it('hands over the kinds the plugin shows', async () => {
    const call = await activate();
    await call('openDefault', { path: 'a.glb' });
    await call('openDefault', { path: 'cad/a.BLEND' });
    expect(electron.opened).toEqual([path.join(dir, 'vault', 'a.glb'), path.join(dir, 'vault', 'cad/a.BLEND')]);
    expect(electron.asked).toEqual([]);
  });

  it('asks once for a kind that only the settings of the window name', async () => {
    const config = { infoExtensions: ['.step'] };
    const call = await activate(config);
    await call('openDefault', { path: 'a.step' });
    expect(electron.opened).toEqual([]);
    electron.answer = 0;
    await call('openDefault', { path: 'a.step' });
    await (await activate(config))('openDefault', { path: 'b.STEP' });
    expect(electron.opened).toHaveLength(2);
    expect(electron.asked).toEqual(['model_viewer.open_default.ask .step', 'model_viewer.open_default.ask .step']);
  });

  it('refuses every other kind, and a runnable one even when the list of the window names it', async () => {
    const call = await activate({ infoExtensions: ['.blend', '.exe', '.ps1', '.lnk', '.py', '.docm', '.wsb'] });
    for (const file of ['note.md', 'setup.exe', 'run.PS1', 'link.lnk', 'tool.py', 'plan.docm', 'box.wsb', 'noextension', 'model.exe.', 'a.dwg']) {
      await expect(call('openDefault', { path: file }), file).rejects.toThrow('kind_refused');
    }
    expect(electron.opened).toEqual([]);
    expect(electron.asked).toEqual([]);
  });
});
