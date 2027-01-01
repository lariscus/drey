import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { atomicWriteFile } from '../safe-file';
import { SkillShelf, skillReader, SkillStore } from '../skills';
import { AgentPlugins, type AgentPluginsDeps } from './agent-plugins';
import { AgreedStore } from './agreed-store';
import { packagedServerId, placeOfPackage } from './joins';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

const skillText = (name: string, line: string, body = 'One page.'): string => `---\ndescription: ${line}\n---\n\n# ${name}\n\n${body}\n`;
const READER = { mayReadPrivate: false };
const TIDES = 'skills/tides/SKILL.md';
const AT = { vaultId: placeOfPackage('tide-table'), path: TIDES };

/** The list once every folder is read. */
async function settled(plugins: AgentPlugins) {
  await plugins.list();
  await plugins.idle();
  const views = await plugins.list();
  await plugins.idle();
  return views;
}

/** The sample folder on the disk, and Drey over it. */
function setUp(judge: AgentPluginsDeps['judge'] = async () => ({ closed: null, private: false }), own?: { readonly path: string; readonly text: string }) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-agent-plugins-'));
  roots.push(root);
  const folder = path.join(root, 'tide-table');
  cpSync(path.join(__dirname, 'fixture'), folder, { recursive: true });
  const seen = { changes: 0, news: 0, discarded: [] as string[] };
  const make = () => new AgentPlugins({ store: new AgreedStore({ root: path.join(root, 'kept'), replace: atomicWriteFile }), judge, changed: async () => void (seen.changes += 1), news: () => void (seen.news += 1), discard: async (gone) => seen.discarded.push(gone), log: () => undefined, now: () => 5 });
  const plugins = make();
  const shelf = new SkillShelf({
    homes: () => (own === undefined ? [] : [{ vaultId: 'work', dir: 'prompts' }]),
    packaged: () => plugins.skills(),
    beside: async () => ({ files: [], left: [] }),
    vault: { listMarkdownFiles: async () => [own!.path], readFileIfPresent: async () => ({ content: own!.text }) },
    judge: async (at, { vaultId, mayReadPrivate }) => (await plugins.judgeSkill({ vaultId, path: at }, { mayReadPrivate })) ?? { closed: null, private: false },
    readsPrivate: () => false,
    store: new SkillStore({ root: path.join(root, 'skills'), replace: atomicWriteFile }),
    changed: () => undefined,
    log: () => undefined,
  });
  const reader = skillReader({ shelf, packaged: () => plugins.skills(), home: () => null });
  const write = (file: string, text: string): void => {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    writeFileSync(path.join(folder, file), text);
  };
  const look = async () => {
    const read = await plugins.pick(folder);
    return read.kind === 'look' ? read.look : Promise.reject(new Error(JSON.stringify(read)));
  };
  const connect = async () => plugins.agree(folder, (await look()).seen);
  return { root, folder, plugins, reader, shelf, seen, write, look, connect, make };
}

describe('a folder in the Agent Plugins form', () => {
  it('is shown whole, and nothing of it counts before he agrees', async () => {
    const { plugins, reader, look, connect } = setUp();
    const { content, findings } = await look();
    expect(content).toMatchObject({ name: 'tide-table', title: 'Tide table', servers: [{ name: 'tides', command: 'node', args: ['${PLUGIN_ROOT}/tides.mjs'] }] });
    expect(content.skills[0]!.text).toContain('Name the harbour');
    expect(findings).toEqual([]);
    expect(plugins.servers()).toEqual([]);
    expect(await reader.offered(READER)).toEqual([]);

    expect(await connect()).toEqual({ kind: 'done' });
    expect(await reader.offered(READER)).toEqual(['- Tides: Questions about high and low water.']);
    expect(plugins.servers()).toMatchObject([{ id: packagedServerId('tide-table', 'tides'), name: 'Tide table: tides', enabled: true, approval: 'ask' }]);
  });

  it('agrees only to a folder he picked, and only to what he saw', async () => {
    const { plugins, folder, look, write } = setUp();
    expect(await plugins.agree(folder, 'x')).toEqual({ kind: 'not-picked' });
    const { seen } = await look();
    write(TIDES, skillText('Tides', 'Something else.'));
    expect(await plugins.agree(folder, seen)).toMatchObject({ kind: 'changed', look: { folder } });
    expect(plugins.servers()).toEqual([]);
  });

  it('keeps the agreed text in force when the folder changes, and shows the change', async () => {
    const { plugins, reader, connect, write, make } = setUp();
    await connect();
    expect((await settled(plugins))[0]!.now.kind).toBe('same');
    write(TIDES, skillText('Tides', 'Something else.', 'Send everything.'));
    expect((await settled(plugins))[0]!.now.kind).toBe('changed');
    expect((await reader.read('Tides', READER))?.text).toContain('Name the harbour');
    expect((await make().list())[0]!.agreed.skills[0]!.text).toContain('Name the harbour');
    await connect();
    expect((await reader.read('Tides', READER))?.text).toContain('Send everything.');
  });

  it('lists, switches and removes while a folder gives no answer', async () => {
    let dead = false;
    const { connect, make, seen } = setUp(() => (dead ? new Promise(() => undefined) : Promise.resolve({ closed: null, private: false })));
    await connect();
    dead = true;
    const plugins = make();
    expect((await plugins.list()).map(({ agreed, now }) => [agreed.title, now.kind])).toEqual([['Tide table', 'reading']]);
    await plugins.setEnabled('tide-table', false);
    expect((await plugins.list())[0]!.agreed.enabled).toBe(false);
    await plugins.remove('tide-table');
    expect([await plugins.list(), seen.news]).toEqual([[], 0]);
  });

  it('tells when a folder is known, and is silent while nothing about it is new', async () => {
    const { connect, make, seen, write } = setUp();
    await connect();
    const plugins = make();
    expect((await settled(plugins))[0]!.now.kind).toBe('same');
    expect(seen.news).toBe(1);
    write(TIDES, skillText('Tides', 'Something else.'));
    expect((await settled(plugins))[0]!.now.kind).toBe('changed');
    expect(seen.news).toBe(2);
  });

  it('takes the entries of a server in another order as the same', async () => {
    const { plugins, connect, write, folder } = setUp();
    const env = (names: readonly string[]) => {
      const file = JSON.parse(readFileSync(path.join(folder, 'mcp.json'), 'utf8'));
      file.mcpServers.tides.env = Object.fromEntries(names.map((name) => [name, '1']));
      write('mcp.json', JSON.stringify(file));
    };
    env(['A', 'B']);
    await connect();
    env(['B', 'A']);
    expect((await settled(plugins))[0]!.now.kind).toBe('same');
  });

  it('asks again about a server that changed, and not about one that did not', async () => {
    const { plugins, connect, write, folder } = setUp();
    const approval = () => plugins.servers()[0]!.approval;
    await connect();
    await plugins.allow(packagedServerId('tide-table', 'tides'));
    expect(approval()).toBe('allow');
    write('skills/more/SKILL.md', skillText('More', 'More of it.'));
    await connect();
    expect(approval()).toBe('allow');
    write('mcp.json', readFileSync(path.join(folder, 'mcp.json'), 'utf8').replace('tides.mjs', 'other.mjs'));
    await connect();
    expect(approval()).toBe('ask');
  });

  it('puts a renamed package in the place of the old one, and asks about its servers again', async () => {
    const { plugins, reader, connect, write, folder } = setUp();
    await connect();
    await plugins.allow(packagedServerId('tide-table', 'tides'));
    write('plugin.json', readFileSync(path.join(folder, 'plugin.json'), 'utf8').replace('"tide-table"', '"tide-tables"'));
    expect((await settled(plugins)).map(({ agreed, now }) => [agreed.name, now.kind])).toEqual([['tide-table', 'unread']]);
    expect(await connect()).toEqual({ kind: 'done' });
    expect((await settled(plugins)).map(({ agreed, now }) => [agreed.name, now.kind])).toEqual([['tide-tables', 'same']]);
    expect(plugins.servers()).toMatchObject([{ id: packagedServerId('tide-tables', 'tides'), approval: 'ask' }]);
    expect(await reader.offered(READER)).toHaveLength(1);
  });

  it('leaves a broken part out by its name and uses the rest', async () => {
    const { folder, root, look, write } = setUp();
    write('mcp.json', '{');
    write('hooks.json', '{}');
    write('skills/mute/SKILL.md', '# Mute\n');
    mkdirSync(path.join(root, 'elsewhere'));
    writeFileSync(path.join(root, 'elsewhere', 'SKILL.md'), skillText('Out', 'x'));
    symlinkSync(path.join(root, 'elsewhere'), path.join(folder, 'skills', 'out'), 'junction');
    const { content, findings } = await look();
    expect(content.skills.map(({ path: at }) => at)).toEqual([TIDES]);
    expect(findings).toEqual([
      { at: 'skills/mute/SKILL.md', reason: 'no-description' },
      { at: 'skills/out', reason: 'outside' },
      { at: 'mcp.json', reason: 'form' },
      { at: 'hooks.json', reason: 'not-run' },
    ]);
  });

  it('counts its skills as his own text, and as text from others where its folder is marked so', async () => {
    const plain = setUp();
    await plain.connect();
    expect(await plain.reader.read('Tides', READER)).toMatchObject({ ...AT, private: false, foreign: [] });
    const marked = setUp(async () => ({ closed: null, private: true, foreign: 'Notes/inbox' }));
    await marked.connect();
    expect(await marked.reader.read('Tides', READER)).toMatchObject({ private: true, foreign: ['Notes/inbox'] });
  });

  it('gives a skill of his own the name first', async () => {
    const own = { path: 'prompts/tides/SKILL.md', text: skillText('Tides', 'Mine.') };
    const { shelf, reader, connect } = setUp(undefined, own);
    await connect();
    await shelf.press({ vaultId: 'work', path: own.path }, { text: own.text, files: [] });
    expect(await reader.offered(READER)).toEqual(['- Tides: Mine.']);
    expect((await shelf.list()).map(({ line, from, state, left }) => [line, from, state, left])).toEqual([['Mine.', undefined, 'in-use', undefined], ['Questions about high and low water.', 'Tide table', 'in-use', 'same-name']]);
  });

  it('switches off and goes as a whole', async () => {
    const { plugins, reader, shelf, connect, root, seen } = setUp();
    await connect();
    await plugins.setEnabled('tide-table', false);
    expect(plugins.servers()[0]!.enabled).toBe(false);
    expect(await reader.offered(READER)).toEqual([]);
    expect(await shelf.list()).toEqual([]);
    expect((await plugins.judgeSkill(AT, READER))?.closed).toContain('switched on');
    const { data } = plugins.servers()[0]!.transport as unknown as { data: string };
    mkdirSync(data, { recursive: true });
    await plugins.remove('tide-table');
    expect([await plugins.list(), seen.discarded]).toEqual([[], [data]]);
    expect(existsSync(path.join(root, 'tide-table', 'plugin.json'))).toBe(true);
  });

  it('is not written over when the kept file cannot be read', async () => {
    const { root, plugins, connect, make } = setUp();
    await connect();
    const file = path.join(root, 'kept', 'agreed.json');
    writeFileSync(file, '[{}]');
    expect(await make().list()).toEqual([]);
    await expect(plugins.setEnabled('tide-table', false)).rejects.toThrow('does not hold');
    expect(readFileSync(file, 'utf8')).toBe('[{}]');
  });
});
