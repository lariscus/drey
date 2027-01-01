import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach } from 'vitest';
import { placeOfPackage } from '../../shared/agent-plugins';
import { atomicWriteFile } from '../safe-file';
import { SkillShelf, skillReader, SkillStore } from '../skills';
import { AgentPlugins, type AgentPluginsDeps } from './agent-plugins';
import { AgreedStore } from './agreed-store';
import { BroughtSkills } from './brought-skills';
import { GithubSkills } from './github';
import { FakeGithub } from './github-client.fake';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

export const skillText = (name: string, line: string, body = 'One page.'): string => `---\ndescription: ${line}\n---\n\n# ${name}\n\n${body}\n`;
export const READER = { mayReadPrivate: false };
export const TIDES = 'skills/tides/SKILL.md';
export const AT = { vaultId: placeOfPackage('tide-table'), path: TIDES };

/** The list once every folder is read. */
export async function settled(plugins: AgentPlugins) {
  await plugins.list();
  await plugins.idle();
  const views = await plugins.list();
  await plugins.idle();
  return views;
}

/** The sample folder on the disk, a repository on GitHub and a plugin with skills, and Drey over them. */
export function setUp(judge: AgentPluginsDeps['judge'] = async () => ({ closed: null, private: false }), own?: { readonly path: string; readonly text: string }) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-agent-plugins-'));
  roots.push(root);
  const folder = path.join(root, 'tide-table');
  cpSync(path.join(__dirname, 'fixture'), folder, { recursive: true });
  const github = new FakeGithub();
  /** The time, and whether the plugin runs whose `skills/` lies at `crew/skills`. */
  const state = { now: 5, running: true };
  const seen = { changes: 0, news: 0, discarded: [] as string[] };
  const make = () => new AgentPlugins({ store: new AgreedStore({ root: path.join(root, 'kept'), replace: atomicWriteFile }), github: new GithubSkills(github), brought: new BroughtSkills(() => (state.running ? [{ plugin: 'crew', title: 'Crew', folder: path.join(root, 'crew', 'skills') }] : [])), judge, changed: async () => void (seen.changes += 1), news: () => void (seen.news += 1), discard: async (gone) => seen.discarded.push(gone), log: () => undefined, now: () => state.now });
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
  return { root, folder, github, state, plugins, reader, shelf, seen, write, look, connect, make };
}
