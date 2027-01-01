import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseWorkspace } from '../../../packages/workspace/src/parse-workspace';
import { PartContexts } from './part-contexts';
import { RuntimeUsers } from './runtime/runtime-users';
import { fakePart, memorySettings } from './service-part.fake';
import type { AgentSkills } from '../../../shared/plugin-api/skills';

/** Folders on the disk and the settings Drey sent: a service that no Drey is connected to has nothing else. */
let root = '';
let settings: Record<string, unknown> = {};
const at = (...parts: string[]): string => path.join(root, ...parts);
const write = (file: string, text: string): void => {
  mkdirSync(path.dirname(at(file)), { recursive: true });
  writeFileSync(at(file), text);
};
const skillText = (name: string, body: string): string => `---\nname: x\ndescription: Line of ${name}\n---\n\n# ${name}\n\n${body}\n`;
const definition = (id: string, pia = ''): string => `---\nid: ${id}\nname: ${id}\n${pia}---\n`;
const record = (folder: string, text: string, more: object = {}): object => ({ path: `prompts/${folder}/SKILL.md`, byItself: false, foreign: [], version: { text, pressedAt: 1, ...more } });
const PRIVATE = (folder: string): string => `pia:\n  folders:\n    main/${folder}: local\n`;

const workspace = (id: string, more: object = {}): object => ({
  id, name: id, active: false, color: '', icon: '', purpose: '', definitionFile: at(id, '.drey/workspace.md'),
  sources: [{ name: id, kind: 'main', path: at(id), vaultId: id, exists: true }],
  skills: { folder: 'prompts', records: at('userData', `${id}.json`) },
  ...more,
});

async function service(): Promise<AgentSkills> {
  const contexts = new PartContexts({ home: at('home'), settings: memorySettings(settings), setPreferences: async () => undefined, runtimeUsers: new RuntimeUsers(at('home')), token: '', vault: null, build: '', log: () => undefined, mayWork: () => true, changed: () => undefined, restart: async () => ({ ok: true }) });
  return (await contexts.of(fakePart('crew', [], {}, { ownsHome: true }))).skills;
}
const why = async (folder: string, inside: string | null = 'work'): Promise<string> => {
  const skill = await (await service()).forAgent(folder, inside);
  return skill.given ? skill.text : skill.withheld;
};

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'drey-agent-skills-')));
  for (const id of ['work', 'notes', 'other']) {
    write(`${id}/.drey/workspace.md`, definition(id));
  }
  settings = { 'workspaces.registered': [workspace('work', { active: true }), workspace('notes', { notes: 'only' }), workspace('other')] };
  write('work/prompts/reports/SKILL.md', skillText('Reports', 'The draft of now.'));
  write('work/prompts/reports/table.md', 'The draft of now.');
  write('work/prompts/minutes/SKILL.md', skillText('Minutes', 'Never pressed.'));
  write('notes/prompts/letters/SKILL.md', skillText('Letters', 'x'));
  write('other/prompts/tides/SKILL.md', skillText('Tides', 'x'));
  write('userData/work.json', JSON.stringify([record('reports', skillText('Reports', 'One\u200b page.'), { files: [{ path: 'table.md', text: 'A | B' }] })]));
  write('userData/notes.json', JSON.stringify([record('letters', skillText('Letters', 'Short ones.'))]));
  write('userData/other.json', JSON.stringify([record('tides', skillText('Tides', 'By the moon.'))]));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('a skill for an agent, read by a service without Drey', () => {
  it('is the version in use with its files, never the files of now, and without the signs he could not see', async () => {
    expect(await (await service()).forAgent('reports', 'work')).toEqual({ given: true, folder: 'reports', name: 'Reports', line: 'Line of Reports', text: '# Reports\n\nOne page.', files: [{ path: 'table.md', text: 'A | B' }], source: 'workspace work' });
  });

  it('comes from the project the agent works in or the notes folder, and is named with the reason otherwise', async () => {
    expect(await why('letters')).toContain('Short ones.');
    expect(await why('letters', null)).toContain('Short ones.');
    expect(await Promise.all([why('reports', null), why('tides'), why('minutes'), why('none'), why('../../notes/prompts/letters')])).toEqual(['elsewhere', 'elsewhere', 'draft', 'missing', 'missing']);
    expect(await (await service()).forAgents()).toMatchObject([{ folder: 'letters', name: 'Letters', workspace: { id: 'notes' } }, { folder: 'minutes', withheld: 'draft' }, { folder: 'reports', line: 'Line of Reports' }, { folder: 'tides', workspace: { id: 'other' } }]);
  });

  it('is gone with its file, and one that was seen deleted counts again with the same text only', async () => {
    write('userData/work.json', JSON.stringify([record('reports', skillText('Reports', 'One page.'), { missing: true })]));
    expect(await why('reports')).toBe('draft');
    write('work/prompts/reports/SKILL.md', skillText('Reports', 'One page.'));
    expect(await why('reports')).toContain('One page.');
    rmSync(at('work/prompts/reports/SKILL.md'));
    expect(await why('reports')).toBe('missing');
  });
});

const mark = (id: string, folder: string): void => {
  const file = definition(id, PRIVATE(folder));
  write(`${id}/.drey/workspace.md`, file);
  const { pia } = parseWorkspace(file, { id, name: id }).definition;
  settings['workspaces.registered'] = (settings['workspaces.registered'] as { id: string }[]).map((one) => (one.id === id ? { ...one, pia } : one));
};

describe('a skill that is none of his own files', () => {
  const agreed = (title: string, folders: readonly string[], more: object = {}): object => ({
    name: title, title, folder: `github.com/${title}`, origin: { kind: 'github' }, agreedAt: 1, enabled: true, data: 'd', servers: [], allowed: [],
    skills: folders.map((folder) => ({ path: `skills/${folder}/SKILL.md`, text: skillText(folder, `From ${title}.`), files: [{ path: 'run.sh', text: 'x\u200b' }] })), ...more,
  });
  const packages = (...all: object[]): void => write('userData/agreed.json', JSON.stringify(all));
  const brought = (folder: string): void => write(`crew/skills/${folder}/SKILL.md`, skillText(folder, 'From Crew.'));

  beforeEach(() => {
    const skills = { folder: 'prompts', agreed: at('userData/agreed.json'), brought: [{ title: 'Crew', folder: at('crew/skills') }] };
    settings['workspaces.registered'] = ['work', 'notes'].map((id) => workspace(id, { ...(id === 'notes' ? { notes: 'only' } : {}), skills: { ...skills, records: at('userData', `${id}.json`) } }));
  });

  it('comes from a plugin that brings it, then from what he agreed to; one of his own goes before, a draft too', async () => {
    brought('adr');
    packages(agreed('acme/skills', ['adr', 'go', 'reports', 'minutes']), agreed('zeta/skills', ['go']));
    expect(await (await service()).forAgent('go', null)).toEqual({ given: true, folder: 'go', name: 'go', line: 'Line of go', text: '# go\n\nFrom acme/skills.', files: [{ path: 'run.sh', text: 'x' }], source: 'package github.com/acme/skills' });
    expect(await why('adr')).toContain('From Crew.');
    expect(await why('reports')).toContain('One page.');
    expect(await why('minutes')).toBe('draft');
    const views = await (await service()).forAgents();
    expect(views.flatMap(({ folder, from }) => (from === undefined ? [] : [[folder, from]]))).toEqual([['adr', 'Crew'], ['go', 'acme/skills']]);
  });

  it('never stands in for one of his own of another project, nor for one in use whose folder cannot be reached', async () => {
    packages(agreed('acme/skills', ['go', 'reports', 'letters']));
    const rows = async (): Promise<unknown> => (await (await service()).forAgents()).filter(({ folder }) => folder !== 'minutes').map(({ folder, from, withheld }) => [folder, from ?? withheld ?? 'his']);
    expect(await why('reports', 'notes')).toBe('elsewhere');
    expect(await why('letters')).toContain('Short ones.');
    expect(await rows()).toEqual([['go', 'acme/skills'], ['letters', 'his'], ['reports', 'his']]);

    renameSync(at('notes'), at('unplugged'));
    expect(await (await service()).forAgent('letters', 'work')).toMatchObject({ withheld: 'unknown', detail: expect.stringContaining('cannot be reached') });
    expect(await Promise.all([why('go'), why('none')])).toEqual([expect.stringContaining('From acme/skills.'), 'missing']);
    expect(await rows()).toEqual([['go', 'acme/skills'], ['letters', 'unknown'], ['reports', 'his']]);
  });

  it('is not there while its package is switched off, and is unknown while what he agreed to does not read', async () => {
    packages(agreed('acme/skills', ['go'], { enabled: false }), agreed('Crew', ['adr'], { origin: { kind: 'plugin', plugin: 'crew' } }));
    expect(await Promise.all([why('go'), why('adr')])).toEqual(['missing', 'missing']);
    for (const broken of [{}, { ...agreed('acme/skills', []), skills: [{}] }]) {
      packages(broken);
      expect(await Promise.all([why('go'), why('reports')])).toEqual(['unknown', expect.stringContaining('One page.')]);
      expect(await (await service()).forAgents()).toMatchObject([{ folder: 'minutes' }, { folder: 'letters' }, { folder: 'reports' }].sort((a, b) => a.folder.localeCompare(b.folder)));
    }
  });

  it('is closed with the folder it was agreed to from, also when that has gone since', async () => {
    packages(agreed('tides', ['tides'], { origin: undefined, folder: at('work/plugins/tides') }));
    expect(await why('tides')).toContain('From tides.');
    mark('work', 'plugins');
    expect(await why('tides')).toBe('private');
    expect(JSON.stringify(await (await service()).forAgents())).not.toContain('Line of tides');
  });
});

describe('what no agent gets', () => {
  it('a skill whose folder was marked Private after he put it into use: neither its text nor its name and line', async () => {
    mark('work', 'prompts/reports');
    expect(await why('reports')).toBe('private');
    expect(JSON.stringify(await (await service()).forAgents())).not.toContain('Line of Reports');
  });

  it('a skill, when the mark was set while Drey is closed: the lists it sent do not hold any more, so it cannot be judged', async () => {
    write('work/.drey/workspace.md', definition('work', PRIVATE('prompts/reports')));
    expect(await (await service()).forAgent('reports', 'work')).toMatchObject({ given: false, withheld: 'unknown', detail: expect.stringContaining('open Drey') });
  });

  it('a skill that lies behind a link in a Private folder, of another project too', async () => {
    write('other/diary/SKILL.md', skillText('Diary', 'x'));
    symlinkSync(at('other/diary'), at('work/prompts/diary'), 'junction');
    write('userData/work.json', JSON.stringify([record('diary', skillText('Diary', 'x'))]));
    expect(await why('diary')).toContain('x');
    mark('other', 'diary');
    expect(await why('diary')).toBe('private');
  });

  it('a file beside it that is closed by now, while the rest goes', async () => {
    write('work/prompts/reports/home/a.md', 'x');
    write('work/prompts/reports/b.md', 'x');
    write('userData/work.json', JSON.stringify([record('reports', skillText('Reports', 'x'), { files: [{ path: 'home/a.md', text: 'x' }, { path: 'b.md', text: 'x' }] })]));
    mark('work', 'prompts/reports/home');
    expect(await (await service()).forAgent('reports', 'work')).toMatchObject({ files: [{ path: 'b.md' }] });
  });

  it('a file beside it that is not at its place any more, for a mark may cover the one it has now', async () => {
    const files = ['home/a.md', 'b.md', 'c.md'].map((file) => ({ path: file, text: 'x' }));
    files.forEach(({ path: file }) => write(`work/prompts/reports/${file}`, 'x'));
    write('userData/work.json', JSON.stringify([record('reports', skillText('Reports', 'x'), { files })]));
    mark('work', 'prompts/reports/home');
    renameSync(at('work/prompts/reports/home'), at('work/prompts/reports/diary'));
    mkdirSync(at('work/private'));
    renameSync(at('work/prompts/reports/b.md'), at('work/private/b.md'));
    expect(await (await service()).forAgent('reports', 'work')).toMatchObject({ files: [{ path: 'c.md' }] });
  });

  it('anything, while there is no workspace: nobody knows whether the skill is on this computer', async () => {
    settings['workspaces.registered'] = [];
    expect(await (await service()).forAgent('reports', null)).toMatchObject({ given: false, withheld: 'unknown', detail: expect.stringContaining('no workspace') });
    await expect((await service()).forAgents()).rejects.toThrow('agents get skills from a workspace');
  });

  it('anything, while the workspaces were not sent or the versions in use do not read', async () => {
    write('userData/work.json', '{');
    expect(await why('reports')).toBe('unknown');
    settings = {};
    expect(await why('reports')).toBe('unknown');
    await expect((await service()).forAgents()).rejects.toThrow('have not reached');
  });
});
