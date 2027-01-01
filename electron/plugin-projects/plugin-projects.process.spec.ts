import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewPluginProgress } from '../../shared/ipc/plugin-projects';
import type { NewWorkspaceRequest, NewWorkspaceResult } from '../../shared/ipc/workspace';
import { FakeDevKit } from '../../test-support/fake-dev-kit';
import { WorkspaceGit } from '../workspace';
import { ELECTRON_BYTES, FetchedNote, PACKAGE_BYTES } from './downloads';
import { KitArchive } from './kit-archive';
import { NodeStore } from './node-store';
import { PluginProjects, type PluginProjectsDeps } from './plugin-projects';
import { nodeAt } from './plugin-tools';

vi.mock('electron', () => ({}));

let root: string;
let workspacesIn: string;
let kit: FakeDevKit;
let created: { request: NewWorkspaceRequest; made: unknown; about: string }[];
let answer: NewWorkspaceResult;
let forgotten: string[];

function projects(over: Partial<PluginProjectsDeps> = {}): PluginProjects {
  const tools = path.join(root, 'tools');
  return new PluginProjects({
    tools,
    kit: new KitArchive(kit.file),
    nodes: new NodeStore(tools, null, { load: () => Promise.reject(new Error('no fetch')) }, () => Promise.resolve(nodeAt(realpathSync(process.execPath)))),
    fetched: new FetchedNote(tools),
    git: new WorkspaceGit(() => Promise.resolve('git')),
    workspaces: {
      state: () => ({ enabled: true, workspaces: [{ name: 'Cookbook' }], activeId: null, newWorkspacesIn: workspacesIn }) as never,
      create: (request, made) => {
        created.push({ request, made, about: readFileSync(path.join(request.mainFolder!, '.drey', 'plugin-project.json'), 'utf8') });
        return Promise.resolve(answer);
      },
      forget: (id) => (forgotten.push(id), undefined as never),
    },
    env: () => Promise.resolve({ ...process.env, npm_config_cache: path.join(root, 'npm-cache') }),
    pluginNamed: (id) => Promise.resolve(id === 'tags' ? 'Tags' : null),
    hasGit: () => Promise.resolve(true),
    offerNode: () => undefined,
    packaged: false,
    log: () => undefined,
    ...over,
  });
}

const left = (): string[] => (existsSync(workspacesIn) ? readdirSync(workspacesIn) : []);

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plugin-projects-')));
  workspacesIn = path.join(root, 'Drey');
  vi.stubEnv('electron_config_cache', path.join(root, 'electron-cache'));
  created = [];
  forgotten = [];
  answer = { ok: true, id: 'revisit' };
  kit = await new FakeDevKit(root).start();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await kit.stop();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('a name for a new plugin', () => {
  it('gets a folder where new workspaces go, or in the chosen one, and says what is fetched first', async () => {
    expect(await projects().look('Revisit ', null)).toEqual({ folder: path.join(workspacesIn, 'Revisit'), problem: null, download: PACKAGE_BYTES + ELECTRON_BYTES });
    expect((await projects().look('Revisit', root)).folder).toBe(path.join(root, 'Revisit'));
  });

  it('is taken by a workspace, by a plugin and by a folder that holds something', async () => {
    mkdirSync(path.join(workspacesIn, 'Full'), { recursive: true });
    writeFileSync(path.join(workspacesIn, 'Full', 'a.md'), '');
    mkdirSync(path.join(workspacesIn, 'Empty'));
    const problems = await Promise.all(['cookbook', 'Tags', 'Full', 'Empty', ''].map(async (name) => (await projects().look(name, null)).problem));
    expect(problems).toEqual(['The workspace Cookbook has this name.', 'Tags is already a plugin of this Drey.', 'Folder is not empty', null, null]);
  });

  it('is looked at again after a kit that could not be read', async () => {
    const [good, { atime, mtime }] = [readFileSync(kit.file), statSync(kit.file)];
    const write = (data: Buffer): void => (writeFileSync(kit.file, data), utimesSync(kit.file, atime, mtime));
    const all = projects();
    write(Buffer.alloc(good.length));
    await expect(all.look('Revisit', null)).rejects.toThrow();
    write(good);
    expect((await all.look('Revisit', null)).problem).toBeNull();
  });

  it('is of no use without a dev kit, Git or a Node that Drey could fetch', async () => {
    const problem = async (over: Partial<PluginProjectsDeps>): Promise<string | null> => (await projects(over).look('Revisit', null)).problem;
    expect(await problem({ kit: new KitArchive(path.join(root, 'none.tgz')) })).toContain('npm run build:dev-kit');
    expect(await problem({ kit: new KitArchive(path.join(root, 'none.tgz')), packaged: true })).toContain('Install Drey again');
    expect(await problem({ hasGit: () => Promise.resolve(false) })).toBe('Git is not installed.');
    const nodes = new NodeStore(root, null, { load: () => Promise.reject(new Error()) }, () => Promise.resolve(null));
    expect(await problem({ nodes })).toBe('Node 24 is not installed.');
  });
});

describe('a new plugin', () => {
  it('is a repository with its packages in a workspace, and a file says what it is before the workspace is made', async () => {
    const told: NewPluginProgress[] = [];
    const all = projects();
    expect(await all.create('Revisit', null, (progress) => told.push(progress), 'Shows old notes again.')).toEqual({ status: 'made', workspaceId: 'revisit' });

    const main = path.join(workspacesIn, 'Revisit');
    const project = path.join(main, 'revisit');
    expect(created[0]!.request).toMatchObject({ name: 'Revisit', mainFolder: main, existingFolder: true, folders: [project], purpose: 'Shows old notes again.' });
    expect(created[0]!.made).toEqual({ byNewPlugin: true });
    expect(JSON.parse(created[0]!.about)).toEqual({ id: 'revisit', name: 'Revisit', folder: 'revisit', check: 'npm run check', launch: 'npm run try', package: 'npm run package', linkedFolders: ['node_modules', '.drey-kit', '.drey-docs'] });
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim();
    expect([git('log', '--format=%s'), git('status', '--porcelain'), git('branch', '--show-current')]).toEqual(['Initial commit', '', 'main']);
    expect(git('ls-files').split('\n')).toEqual(expect.arrayContaining(['README.md', 'drey-version.json', 'package-lock.json']));
    expect(existsSync(path.join(project, 'node_modules', 'electron', 'installed.txt'))).toBe(true);
    expect(left()).toEqual(['Revisit']);

    const total = PACKAGE_BYTES + ELECTRON_BYTES;
    expect([told[0], told.at(-1)]).toEqual([{ loaded: 0, total }, { loaded: total, total }]);
    expect(told.map(({ loaded }) => loaded)).toEqual(told.map(({ loaded }) => loaded).sort((a, b) => a - b));
    expect((await all.look('Another', null)).download).toBe(ELECTRON_BYTES);
  }, 60_000);

  it('that is stopped leaves nothing, not even the folder it would have been the first in', async () => {
    kit.held = true;
    const all = projects();
    const running = all.create('Revisit', null, () => undefined);
    await vi.waitFor(() => expect(kit.asked).toContain('/electron-1.0.0.tgz'), { timeout: 30_000 });
    expect(left()).toHaveLength(1);
    await all.stop();
    expect(await running).toEqual({ status: 'stopped' });
    expect([existsSync(workspacesIn), created]).toEqual([false, []]);
    expect(readdirSync(path.join(root, 'tools'))).toEqual([]);
  }, 60_000);

  it('that fails says why and leaves nothing', async () => {
    await kit.stop();
    vi.stubEnv('npm_config_fetch_retries', '0');
    expect(await projects().create('Revisit', null, () => undefined)).toEqual({ status: 'failed', message: 'The package registry of npm cannot be reached.' });
    kit = await new FakeDevKit(root).start();
    answer = { ok: false, error: 'Crew is not ready.' };
    expect(await projects().create('Revisit', null, () => undefined)).toEqual({ status: 'failed', message: 'Crew is not ready.' });
    expect(left()).toEqual([]);
  }, 60_000);

  it('has its packages also in a folder with any signs and on a computer set up for production', async () => {
    const env = (): Promise<NodeJS.ProcessEnv> => Promise.resolve({ ...process.env, NODE_ENV: 'production', npm_config_cache: path.join(root, 'npm-cache') });
    const parent = path.join(root, 'Łukasz 日本');
    expect(await projects({ env }).create('Revisit', parent, () => undefined)).toMatchObject({ status: 'made' });
    expect(readdirSync(path.join(parent, 'Revisit', 'revisit', 'node_modules'))).toEqual(expect.arrayContaining(['electron', 'tiny']));
  }, 60_000);

  it('without its Electron is an error', async () => {
    await kit.stop();
    kit = await new FakeDevKit(root, false).start();
    expect(await projects().create('Revisit', null, () => undefined)).toEqual({ status: 'failed', message: 'npm did not install Electron.' });
    expect(left()).toEqual([]);
  }, 60_000);

  it('leaves a file alone that got its name meanwhile', async () => {
    const own = path.join(workspacesIn, 'Revisit');
    const git = { startRepository: () => (writeFileSync(own, 'mine'), Promise.resolve({ ok: true } as const)) };
    expect(await projects({ git: git as never }).create('Revisit', null, () => undefined)).toEqual({ status: 'failed', message: 'Folder is not empty' });
    expect([readFileSync(own, 'utf8'), left()]).toEqual(['mine', ['Revisit']]);
  }, 60_000);

  it('goes again when its workspace cannot be made, or Cancel comes while it is', async () => {
    const all = projects();
    const state = (): never => ({ workspaces: [], newWorkspacesIn: workspacesIn }) as never;
    const forget = (id: string): never => forgotten.push(id) as never;
    const broken = projects({ workspaces: { state, forget, create: () => Promise.reject(new Error('EPERM')) } });
    expect(await broken.create('Revisit', null, () => undefined)).toEqual({ status: 'failed', message: 'EPERM' });
    expect(left()).toEqual([]);
    const late: PluginProjects = projects({ workspaces: { state, forget, create: () => (void late.stop(), Promise.resolve(answer)) } });
    expect(await late.create('Revisit', null, () => undefined)).toEqual({ status: 'stopped' });
    expect([left(), forgotten, (await all.look('Revisit', null)).problem]).toEqual([[], ['revisit'], null]);
  }, 60_000);

  it('is made also when the folder it was made in cannot be cleared', async () => {
    const note = path.join(root, 'tools', 'working.json');
    const git = { startRepository: () => (rmSync(note), mkdirSync(path.join(note, 'held'), { recursive: true }), Promise.resolve({ ok: true } as const)) };
    expect(await projects({ git: git as never }).create('Revisit', null, () => undefined)).toMatchObject({ status: 'made' });
  }, 60_000);

  it('is all that the next start clears, whatever the note of it names', async () => {
    const own = path.join(root, 'his folder');
    const link = path.join(root, '.new-plugin-abcDE1');
    mkdirSync(own);
    writeFileSync(path.join(own, 'a.md'), '');
    symlinkSync(own, link, 'junction');
    mkdirSync(path.join(root, 'tools'));
    for (const folder of [own, link, undefined]) {
      writeFileSync(path.join(root, 'tools', 'working.json'), JSON.stringify({ folder, pid: 2 ** 30 }));
      await projects().sweep();
    }
    expect([readdirSync(own), existsSync(link), readdirSync(path.join(root, 'tools'))]).toEqual([['a.md'], true, []]);
  });

  it('of a Drey that was ended is cleared at the next start, and that of another one that runs is not', async () => {
    const work = path.join(root, '.new-plugin-abcDE1');
    mkdirSync(path.join(root, 'tools'));
    const note = (pid: number): void => writeFileSync(path.join(root, 'tools', 'working.json'), JSON.stringify({ folder: work, pid }));
    mkdirSync(work);
    note(process.pid);
    await projects().sweep();
    expect(existsSync(work)).toBe(true);
    note(2 ** 30);
    await projects().sweep();
    expect([existsSync(work), readdirSync(path.join(root, 'tools'))]).toEqual([false, []]);
  });
});
