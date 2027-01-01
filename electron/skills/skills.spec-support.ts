import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach } from 'vitest';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { atomicWriteFile } from '../safe-file';
import { judgeRead } from '../plugin-host';
import { createSkills } from './create-skills';
import { SkillStore, type SkillStoreOptions } from './skill-store';

export const DIR = 'templates/prompts';
export const REPORTS = `${DIR}/reports/SKILL.md`;
export const skillText = (name: string, line: string, body = 'One page.'): string => `---\nname: x\ndescription: "${line}"\nallowed-tools: web_fetch\n---\n\n# ${name}\n\n${body}\n`;

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

/** The skills over two folders held in memory, `work` in front and `notes` beside it, with a real store and the real access rules. */
export function skillsOver(files: Record<string, string>, rights: Partial<AccessWorkspace> = {}) {
  const disk = new Map(Object.entries(files));
  const away = new Set<string>();
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-skills-'));
  roots.push(root);
  const state = { readsPrivate: false, now: 1000 };
  /** Its lists may change while a chat goes on. */
  const workspace: { -readonly [K in keyof AccessWorkspace]: AccessWorkspace[K] } = { active: true, sources: [{ name: 'Work', kind: 'main', vaultId: 'work' }, { name: 'Notes', kind: 'repository', vaultId: 'notes' }, { name: 'Closed', kind: 'repository', vaultId: 'closed' }], ...rights };
  const vaults = () => [
    { id: 'work', name: 'Work', path: 'C:/w', exists: true, active: true },
    { id: 'notes', name: 'Notes', path: 'C:/n', exists: true, active: false, notes: true as const },
  ];
  const there = (vaultId: string): void => {
    if (away.has(vaultId)) {
      throw new Error('The folder is not there.');
    }
  };
  const read = async (file: string, vaultId = 'work') => {
    there(vaultId);
    const content = disk.get(`${vaultId}:${file}`);
    return content === undefined ? null : { content };
  };
  const vault = {
    resolveVaultId: (id?: string) => id ?? 'work',
    realPath: async (file: string, vaultId: string) => ((await read(file, vaultId)) === null ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) : file),
    readFile: async (file: string, vaultId?: string) => (await read(file, vaultId)) ?? Promise.reject(new Error('ENOENT')),
    listVaults: vaults,
    listAllVaults: vaults,
    getActiveVaultId: () => 'work',
    readFileIfPresent: read,
    listMarkdownFiles: async (vaultId = 'work', under = '') => {
      there(vaultId);
      return [...disk.keys()].filter((key) => key.startsWith(`${vaultId}:${under}/`)).map((key) => key.slice(vaultId.length + 1));
    },
  } as never;
  const readPoint = { access: (flag: boolean) => vaultAccessOf([workspace], flag), readsPrivate: () => state.readsPrivate } as never;
  /** One Drey; `locks`: those it shares with another one on the same computer. */
  const make = (locks?: SkillStoreOptions['locks']) =>
    createSkills({
      vault,
      readPoint,
      vaults,
      promptsDirOf: () => DIR,
      beside: async ({ vaultId, path: file }) => {
        const folder = `${vaultId}:${file.slice(0, -'SKILL.md'.length)}`;
        return { left: [], files: [...disk].filter(([key]) => key.startsWith(folder) && !key.endsWith('/SKILL.md')).map(([key, text]) => ({ path: key.slice(folder.length), text })) };
      },
      store: new SkillStore({ root, replace: atomicWriteFile, ...(locks === undefined ? {} : { locks }) }),
      changed: () => undefined,
      log: () => undefined,
    });
  const { shelf, reader } = make();
  const judge = (file: string, reader: { readonly vaultId?: string; readonly mayReadPrivate: boolean }) => judgeRead({ readPoint, vaultManager: vault }, file, reader);
  return { shelf, reader, disk, away, state, root, workspace, judge, again: make };
}
