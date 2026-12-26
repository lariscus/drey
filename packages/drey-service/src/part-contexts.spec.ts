import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { decideAccess } from '../../../shared/vault-tools';
import { PartContexts, partNotes, type PartContextsDeps } from './part-contexts';
import { RuntimeUsers } from './runtime/runtime-users';
import { fakePart, memorySettings } from './service-part.fake';

const home = mkdtempSync(path.join(os.tmpdir(), 'drey-contexts-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const contextsOver = (data: Record<string, unknown>, over: Partial<PartContextsDeps> = {}): PartContexts =>
  new PartContexts({
    home,
    settings: memorySettings(data),
    setPreferences: async (patch) => void (data['asked of the shell'] = patch),
    runtimeUsers: new RuntimeUsers(home),
    token: 'tok',
    vault: null,
    build: 'b',
    log: () => undefined,
    mayWork: () => true,
    changed: () => undefined,
    restart: async () => ({ ok: true }),
    ...over,
  });

describe('what a part is given', () => {
  it('its own folder, and its own section of the settings: it reads and lists no key of another', async () => {
    const data: Record<string, unknown> = { 'engine.token': 'secret', 'part.two.name': 'other' };
    const context = await contextsOver(data).of(fakePart('one', []));
    expect(context.dataFolder).toBe(path.join(home, 'parts', 'one'));
    expect(statSync(context.dataFolder).isDirectory()).toBe(true);
    await context.settings.setMany([['name', 'mine'], ['size', 2]]);
    expect(data['part.one.name']).toBe('mine');
    expect(await context.settings.get('engine.token')).toBeUndefined();
    expect(await context.settings.all()).toEqual({ name: 'mine', size: 2 });
    await context.settings.delete('size');
    expect(await context.settings.all()).toEqual({ name: 'mine' });
  });

  it('the part older than the contract keeps the home and the keys as they lie on the disk', async () => {
    const context = await contextsOver({ 'dk.store': 'E:/store' }).of(fakePart('crew', [], {}, { ownsHome: true, shipped: { folder: 'F', stamped: ['prompts'] } }));
    expect(context).toMatchObject({ dataFolder: home, shippedFiles: 'F', token: 'tok' });
    expect(await context.settings.get('dk.store')).toBe('E:/store');
  });

  it("the shell's keys stay the shell's: the home's part reads them, its write of a preference goes to the shell, any other is refused", async () => {
    const data: Record<string, unknown> = { 'engine.token': 'secret', 'service.enabled': false };
    const { settings } = await contextsOver(data).of(fakePart('crew', [], {}, { ownsHome: true }));
    expect(await settings.get('service.enabled')).toBe(false);
    await settings.setMany([['service.enabled', true], ['service.runnerStopped', true]]);
    expect(data).toEqual({ 'engine.token': 'secret', 'service.enabled': false, 'service.homeOwner': 'crew', 'service.runnerStopped': true, 'asked of the shell': { enabled: true } });
    await expect(settings.set('engine.token', 'mine')).rejects.toThrow('only read it');
    await expect(settings.delete('service.vaultPath')).rejects.toThrow('only read it');
    await expect(settings.setMany([['dk.path', 'x'], ['service.vaultPath', 'V']])).rejects.toThrow('only read it');
    expect(data['dk.path']).toBeUndefined();
  });
});

describe('the files of a process that outlives the service', () => {
  it('are kept for it in the runtime folder; elsewhere, and when that cannot be noted, the answer is no', async () => {
    const copy = path.join(home, 'runtime', 'parts', 'one', 'ab12', 'one.js');
    const installed = path.join(home, 'installed.js');
    mkdirSync(path.dirname(copy), { recursive: true });
    [copy, installed].forEach((file) => writeFileSync(file, ''));
    const said: string[] = [];
    const { keepFiles } = await contextsOver({}, { log: (_, message) => void said.push(message) }).of(fakePart('one', []));
    expect([await keepFiles(process.pid, [copy]), await keepFiles(process.pid, [installed])]).toEqual([true, false]);
    expect([...(await new RuntimeUsers(home).versions())]).toEqual([path.join('parts', 'one', 'ab12')]);
    rmSync(path.join(home, 'runtime', 'users'), { recursive: true });
    writeFileSync(path.join(home, 'runtime', 'users'), 'in the way');
    expect(await keepFiles(process.pid, [copy])).toBe(false);
    expect(said).toEqual([expect.stringContaining('could not be noted')]);
  });
});

describe('the names and the secrets of a part', () => {
  it('a line is written under a component the part has, else under the part: no other name, no way out of the folder', async () => {
    const names: string[] = [];
    const { log } = await contextsOver({}, { log: (component) => void names.push(component) }).of(fakePart('my-part', [], {}, { componentNames: ['reader'] }));
    ['reader', 'my-part', '../../escaped', 'service', 'engine'].forEach((name) => log(name, 'x'));
    expect(names).toEqual(['reader', 'my-part', 'my-part', 'my-part', 'my-part']);
  });

  it('a part hears of its own secrets only', async () => {
    const received = new Set(['chat.apiKey']);
    const settings = { ...memorySettings(), secretReceived: (key: string) => received.has(key) };
    const contexts = contextsOver({}, { settings });
    const secrets = [{ key: 'chat.apiKey' }];
    const crew = await contexts.of(fakePart('crew', [], {}, { ownsHome: true, secrets }));
    const other = await contexts.of(fakePart('one', [], {}, { secrets }));
    expect([crew.settings.secretsReceived(), other.settings.secretsReceived()]).toEqual([true, false]);
    received.add('part.one.chat.apiKey');
    expect(other.settings.secretsReceived()).toBe(true);
  });
});

describe('notes by the read point', () => {
  const workspace = { id: 'w', name: 'W', active: true, color: '', icon: '', purpose: '', sources: [{ vaultId: '', name: 'Main', kind: 'main', path: 'N:/ws', exists: true }, { vaultId: 'notes', name: 'Notes', kind: 'folder', path: 'N:/notes', exists: true }], pia: { default: 'open', folders: { 'Notes/diary': 'local', 'Notes/shut': 'none' } } };
  const answer = async (mayReadPrivate: boolean, file: string): Promise<unknown> => {
    const access = await partNotes(memorySettings({ 'workspaces.registered': [workspace] })).access(mayReadPrivate);
    return decideAccess(access, 'notes', file);
  };

  it('a private folder is read only by a reader with the flag, a denied one by nobody', async () => {
    expect(await answer(false, 'a.md')).toBe('open');
    expect(await answer(false, 'diary/a.md')).toBe('local');
    expect(await answer(true, 'diary/a.md')).toBe('open');
    expect(await answer(true, 'shut/a.md')).toBe('none');
  });

  it('lists that never came or do not read are an error, not an open door; an empty list has no gate', async () => {
    await expect(partNotes(memorySettings()).access(false)).rejects.toThrow('have not reached');
    await expect(partNotes(memorySettings({ 'workspaces.registered': 'broken' })).access(false)).rejects.toThrow('do not read');
    expect(await partNotes(memorySettings({ 'workspaces.registered': [] })).access(false)).toBeUndefined();
  });

  it('folders for an agent and for the owner\'s device; the device reads by the lists as they were sent', async () => {
    const file = 'N:/ws/.drey/workspace.md';
    const sent = [{ ...workspace, definitionFile: file }];
    const notes = partNotes(memorySettings({ 'workspaces.registered': sent }), async () => '---\nname: W\npia:\n  folders:\n    Notes/new: none\n---\n');
    const closed = async (reader: 'agent' | 'owner'): Promise<string[]> => (await notes.folders(reader)).closed.map((folder) => folder.folder);
    expect(await closed('agent')).not.toEqual([]);
    const device = await notes.device();
    expect(['a.md', 'diary/a.md', 'shut/a.md'].map((at) => decideAccess(device, 'notes', at))).toEqual(['open', 'open', 'none']);
    const plain = partNotes(memorySettings({ 'workspaces.registered': [workspace] }));
    expect((await plain.folders('agent')).closed.map(({ folder }) => folder)).toEqual(expect.arrayContaining(['diary', 'shut']));
    expect((await plain.folders('owner')).closed.map(({ folder }) => folder)).toEqual(['shut']);
  });

  it('no folders and no device answer without the lists', async () => {
    await expect(partNotes(memorySettings()).folders('agent')).rejects.toThrow('have not reached');
    await expect(partNotes(memorySettings()).device()).rejects.toThrow('have not reached');
  });
});
