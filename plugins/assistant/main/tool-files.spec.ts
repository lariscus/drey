import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatToolEntry } from '../shared/chat-note';
import { FINDERS, toolSteps } from './tool-files';
import { pathsIn } from './named-files';
import { placesOf } from './tool-places';

/** Where a tool may be written that a chat is offered. */
const ROOTS = ['shared', 'electron', 'plugins', 'packages'];

function sources(dir: string): readonly string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      return ['node_modules', 'dist', 'fixtures'].includes(entry.name) ? [] : sources(at);
    }
    return /\.ts$/.test(entry.name) && !/\.(spec|fake|d)\.ts$|spec-support/.test(entry.name) ? [at] : [];
  });
}

/** The names of the tools a file describes for a model: `name`, `description`, then the schema of the arguments. */
function toolsIn(file: string): readonly string[] {
  const text = readFileSync(file, 'utf-8');
  return [...text.matchAll(/\bname: ('[a-z_]+'|[A-Z][A-Z_]+),\s*description:(?:(?!\bname: ['A-Z])[\s\S]){0,3000}?\b(?:parameters|inputSchema)\b/g)].map(([, name]) => {
    const constant = name!.startsWith("'") ? name! : new RegExp(`const ${name} = ('[^']+')`).exec(text)?.[1];
    return constant?.slice(1, -1) ?? `${name} in ${file}`;
  });
}

describe('what a tool entry holds of files', () => {
  it('is said of every tool in FINDERS: a new one says there how its files are found, or that it holds none', () => {
    const root = path.resolve(__dirname, '../../..').replace(/\\/g, '/');
    const written = [...new Set(ROOTS.flatMap((dir) => sources(`${root}/${dir}`)).flatMap(toolsIn))].sort();
    expect(written.filter((name) => !FINDERS.has(name))).toEqual([]);
    // The search still finds them: one of each kind.
    expect(written).toEqual(expect.arrayContaining(['vault_read', 'vault_propose', 'errand_write', 'repo_grep', 'tasks_list', 'template_list', 'guide_read', 'web_fetch', 'question', 'propose_view', 'skill_draft', 'build']));
  });

  it('a listing is asked about by folder, whatever it holds', () => {
    const files = Array.from({ length: 200 }, (_, at) => `notes/day ${at}.md`);
    const [step] = toolSteps({ tool: entries('vault_list', {}, `203 files in Work:\n${files.join('\n')}\nother/a.md\nREADME.md\nLICENSE\nDenied \u2014 do not read, do not ask: secret/`) });
    expect(step!.files.map((file) => file.path)).toEqual(['notes/day 199.md', 'other/a.md', 'README.md', 'LICENSE']);
  });

  it('a refused move closes what it names, and binds nothing', () => {
    const [step] = toolSteps({ tool: entries('vault_move', { from: 'a.md', to: 'p/a.md' }, 'Error: p/ is closed.') });
    expect(step!.files).toEqual([{ path: 'a.md', of: 'name', loose: true }, { path: 'p/a.md', of: 'name', loose: true }]);
  });

  it('a tool that knows no vaults may mean a file of any, and what can be no path means none', () => {
    const opts = { activeVaultId: 'work', mayReadPrivate: false, vaults: [{ id: 'work' }, { id: 'notes' }] };
    expect(placesOf({ path: 'a/b.md', anywhere: true }, [], opts)).toEqual([{ path: 'a/b.md', vaultId: 'work' }, { path: 'a/b.md', vaultId: 'notes' }]);
    expect(placesOf({ path: 'and so on./b', anywhere: true }, [], opts)).toEqual([]);
  });

  it('a day of the journal is judged by the folder for daily notes', () => {
    const [step] = toolSteps({ tool: entries('journal_read', { day: '2026-12-01' }, 'Journal of 2026-12-01:\n- x') });
    const vaults = [{ id: 'work' }, { id: 'notes', dailyDir: 'Daily' }];
    expect(placesOf(step!.files[0]!, [], { activeVaultId: 'work', mayReadPrivate: false, vaults })).toEqual([{ path: 'Daily', vaultId: 'notes', of: 'folder' }]);
    expect(placesOf(step!.files[0]!, [], { activeVaultId: 'work', mayReadPrivate: false, vaults: [{ id: 'work' }] })).toEqual([{ path: '', vaultId: 'work' }]);
  });
});

describe('the paths an unknown tool names', () => {
  it.each<[string, unknown, readonly string[]]>([
    ['in nested arguments', { files: [{ at: 'a/b.md' }] }, ['a/b.md']],
    ['in JSON', '{"path":"My plans/b.md"}', ['plans/b.md', 'My plans/b.md']],
    ['in a sentence', 'I read ./a/x/../b.md.', ['a/b.md', 'read a/b.md', 'I read a/b.md']],
    ['on a disk', 'file:///C:/w/a/b.md:12', ['C:/w/a/b.md']],
    ['but no address of a page', 'See https://example.com/a/b.md', []],
  ])('%s', (_name, value, expected) => {
    expect(pathsIn(value)).toEqual(expected);
  });
});

function entries(name: string, args: unknown, content: string): ChatToolEntry[] {
  return [{ kind: 'call', id: 'c', name, arguments: args }, { kind: 'result', id: 'c', content }];
}
