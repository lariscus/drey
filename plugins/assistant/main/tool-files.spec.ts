import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChatToolEntry } from '../shared/chat-note';
import { FINDERS, toolSteps } from './tool-files';
import { pathsIn } from '../../../shared/vault-tools';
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
function toolsIn(text: string, constants: ReadonlyMap<string, string>): readonly string[] {
  return [...text.matchAll(/\bname: ('[a-z_]+'|[A-Z][A-Z_]+),\s*description:(?:(?!\bname: ['A-Z])[\s\S]){0,3000}?\b(?:parameters|inputSchema)\b/g)].map(([, name]) => {
    return name!.startsWith("'") ? name!.slice(1, -1) : (constants.get(name!) ?? name!);
  });
}

describe('what a tool entry holds of files', () => {
  it('is said of every tool in FINDERS: a new one says there how its files are found, or that it holds none', () => {
    const root = path.resolve(__dirname, '../../..').replace(/\\/g, '/');
    const texts = ROOTS.flatMap((dir) => sources(`${root}/${dir}`)).map((file) => readFileSync(file, 'utf-8'));
    const constants = new Map(texts.flatMap((text) => [...text.matchAll(/\bconst ([A-Z][A-Z_]+) = '([^']+)'/g)].map(([, name, value]): [string, string] => [name!, value!])));
    const written = [...new Set(texts.flatMap((text) => toolsIn(text, constants)))].sort();
    expect(written.filter((name) => !FINDERS.has(name))).toEqual([]);
    // The search still finds them: one of each kind.
    expect(written).toEqual(expect.arrayContaining(['vault_read', 'vault_propose', 'errand_write', 'repo_grep', 'tasks_list', 'guide_read', 'web_fetch', 'web_needs_you', 'web_tabs_list', 'web_tab_read', 'question', 'propose_view', 'skill_draft']));
  });

  it('may be fetched again only where the tool reads: a new one that says `again` is named here', () => {
    const root = path.resolve(__dirname, '../../..').replace(/\\/g, '/');
    const texts = ROOTS.flatMap((dir) => sources(`${root}/${dir}`)).map((file) => readFileSync(file, 'utf-8'));
    const named = texts.flatMap((text) => [...text.matchAll(/\bname: ([\w.']+),(?:(?!\bname: )[\s\S]){0,3000}?\bagain: (?:true|'later'),/g)].map(([, name]) => name!));
    // Nothing of the web: such a call leaves the computer again, and may ask him again.
    expect(named.sort()).toEqual(['GIT_LOG', 'GUIDE_READ_TOOL', 'REPO_GREP', 'REPO_LIST', 'REPO_READ', 'SKILL_READ_TOOL', 'TASKS_LIST_TOOL_NAME']);
    const later = texts.flatMap((text) => [...text.matchAll(/\bname: ([\w.']+),(?:(?!\bname: )[\s\S]){0,3000}?\bagain: 'later',/g)].map(([, name]) => name!));
    expect(later.sort()).toEqual(['GUIDE_READ_TOOL', 'SKILL_READ_TOOL']);
  });

  it('a drawing holds the text of its file, and a new one also that of the note it was made for', () => {
    const files = (name: string, args: object, answer: string) => toolSteps({ tool: entries(name, args, answer) }).flatMap((step) => step.files);
    expect(files('vault_drawing', { path: 'a.drawio' }, 'a.drawio.\nBoxes (1):')).toEqual([{ path: 'a.drawio' }]);
    expect(files('vault_drawing_change', { path: 'a.drawio', changes: [] }, 'Error: the drawing has no box "9".')).toEqual([{ path: 'a.drawio' }]);
    const made = 'Created p/attachments/b.drawio.svg. This line shows it in p/a.md:\n![diagram](attachments/b.drawio.svg)';
    expect(files('vault_drawing_create', { note: 'p/a.md', name: 'b', mermaid: 'graph LR' }, made)).toEqual([{ path: 'p/a.md' }, { path: 'p/attachments/b.drawio.svg' }]);
    expect(files('vault_word_create', { path: 'p/a.docx', from: 'p/a.md' }, 'Created p/a-2.docx. Tell the user')).toEqual([{ path: 'p/a.md' }, { path: 'p/a-2.docx' }]);
    expect(files('vault_excel_create', { path: 'p/a.xlsx', sheets: [] }, 'Error: two sheets are called "A". Nothing was written.')).toEqual([{ path: 'p/a.xlsx' }]);
  });

  it('a listing is asked about by folder, whatever it holds', () => {
    const files = Array.from({ length: 200 }, (_, at) => `notes/day ${at}.md`);
    const [step] = toolSteps({ tool: entries('vault_list', {}, `203 files in Work:\n${files.join('\n')}\nother/a.md\nREADME.md\nLICENSE\nDenied \u2014 do not read, do not ask: secret/`) });
    expect(step!.files.map((file) => file.path)).toEqual(['notes/day 199.md', 'other/a.md', 'README.md', 'LICENSE']);
  });

  it('a listing by day is judged by the names in it, also where it is cut in the day', () => {
    const [step] = toolSteps({ tool: entries('vault_list', { changed_since: '2026-12-21', headings: true }, '3 files in Work changed since 2026-12-21, newest first:\nnotes/a.md (changed 2026-12-29)\n  1: # A\nREADME.md (changed 2026-12-22)\nother/b.md (changed 2026-') });
    expect(step!.files).toEqual([{ path: 'notes/a.md' }, ...['notes/a.md', 'README.md', 'other/b.md'].map((path) => ({ path, of: 'name' }))]);
  });

  it('a history is judged where the host says its commits lie, else by all of the folder', () => {
    const [call, result] = entries('git_log', { path: 'src' }, '<untrusted source="repo" origin="game/src">\nData.\n1 commits in game');
    expect(toolSteps({ tool: [call!, result!] })[0]!.files).toEqual([{ path: 'src', of: 'folder', vault: 'game' }]);
    expect(toolSteps({ tool: [{ ...call!, vault: 'v1', folders: ['src', ''] } as ChatToolEntry, result!] })[0]!.files).toEqual([{ path: 'src/x', of: 'name', vault: 'v1' }, { path: 'x', of: 'name', vault: 'v1' }]);
  });

  it('a question names the picture files beside its answers, and none for a picture that lies in no file', () => {
    const line = (of: string): string => `[picture ${'a'.repeat(32)} of ${of}]`;
    const [step] = toolSteps({ tool: entries('question', { options: [{ picture: 'p/a.png' }, { picture: line('v1:p/b.png') }, { picture: line('ability:Viewport') }, {}] }, 'The question is on a card') });
    expect(step!.files).toEqual([{ path: 'p/a.png', of: 'guess', loose: true }, { path: 'p/b.png', vault: 'v1', of: 'name', loose: true }, { path: 'Viewport', vault: 'ability', of: 'name', loose: true }]);
  });

  it('a declined move closes what it names, and binds nothing', () => {
    const [step] = toolSteps({ tool: entries('vault_move', { from: 'a.md', to: 'p/a.md' }, 'Error: the user declined the move.') });
    expect(step!.files).toEqual([{ path: 'a.md', of: 'name', loose: true }, { path: 'p/a.md', of: 'name', loose: true }]);
  });

  it('a tool that knows no vaults may mean a file of any, and what can be no path means none', () => {
    const opts = { activeVaultId: 'work', mayReadPrivate: false, vaults: [{ id: 'work' }, { id: 'notes' }] };
    expect(placesOf({ path: 'a/b.md', of: 'guess' }, [], opts)).toEqual([{ path: 'a/b.md', vaultId: 'work', of: 'guess' }, { path: 'a/b.md', vaultId: 'notes', of: 'guess' }]);
    expect(placesOf({ path: 'and so on./b', of: 'guess' }, [], opts)).toEqual([]);
  });

  it('a day of the journal is judged by the folder for daily notes', () => {
    const [step] = toolSteps({ tool: entries('journal_read', { day: '2026-12-01' }, 'Journal of 2026-12-01:\n- x') });
    const vaults = [{ id: 'work' }, { id: 'notes', dailyDir: 'Daily' }];
    expect(placesOf(step!.files[0]!, [], { activeVaultId: 'work', mayReadPrivate: false, vaults })).toEqual([{ path: 'Daily', vaultId: 'notes', of: 'folder' }]);
    expect(placesOf(step!.files[0]!, [], { activeVaultId: 'work', mayReadPrivate: false, vaults: [{ id: 'work' }] })).toEqual([{ path: '', vaultId: 'work', of: 'folder' }]);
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
