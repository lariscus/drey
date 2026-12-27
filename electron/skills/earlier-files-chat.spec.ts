/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugin: the Assistant's engine over the real read point */
import { describe, expect, it } from 'vitest';
import { BOUND_KEY } from '../../plugins/assistant/main/conversation-binding';
import type { AskRequest } from '../../plugins/assistant/shared/ask';
import { untrustedResult } from '../../shared/llm';
import { chatOver, type ScriptedCall } from './chat.spec-support';
import { skillsOver } from './skills.spec-support';

/** ADR-0141: what an earlier turn holds of a file is judged again, by the real read point, before it goes to a model once more. */
const HARBOUR = 'projects/harbour.md';
const LINE = 'The crane costs 4,000.';
/** The folder in the vault and in the repository, as the lists name them. */
const folders = (state: 'none' | 'local') => ({ default: 'open' as const, folders: { 'main/projects': state, 'Notes/projects': state } });

const read = (args: Record<string, unknown>, answer = `1: ${LINE}\n[${HARBOUR} \u2014 all 1 lines]`): ScriptedCall => ({ name: 'vault_read', args, answer });
const found = (...heads: string[]): ScriptedCall => ({ name: 'vault_search', args: { query: 'crane' }, answer: [`${heads.length} matching lines for "crane":`, '', ...heads.flatMap((head) => [head, `  1: ${LINE}`, ''])].join('\n') });

const repo = (name: string, args: Record<string, unknown>, answer: string): ScriptedCall => ({ name, args, answer: untrustedResult('repo', ['Notes', args['path']].filter((part) => part !== undefined).join('/'), answer) });

const TOOLS: readonly [string, ScriptedCall][] = [
  ['vault_read', read({ path: HARBOUR })],
  ['vault_read with the name of the vault', read({ path: HARBOUR, vault: 'Work' })],
  ['vault_read with the label of the vault', read({ path: `work:${HARBOUR}` })],
  ['vault_read of a PDF', read({ path: 'projects/harbour.pdf' }, `[page 1]\n${LINE}\n[projects/harbour.pdf \u2014 all 1 pages]`)],
  ['vault_search', found('README.md \u2014 Start', `${HARBOUR} \u2014 Costs`)],
  ['vault_search by a tag, over both vaults', found(`work:${HARBOUR}:12 \u2014 Costs`)],
  ['vault_list with headings', { name: 'vault_list', args: { headings: true }, answer: `2 files in Work:\nREADME.md\n${HARBOUR}\n  1: # ${LINE}` }],
  ['vault_edit', { name: 'vault_edit', args: { path: HARBOUR, edits: [{ old_text: LINE, new_text: 'Free.' }] }, answer: 'Changed.' }],
  ['vault_list', { name: 'vault_list', args: {}, answer: `2 files in Work:\nREADME.md\n${HARBOUR}` }],
  ['vault_list of folders', { name: 'vault_list', args: {}, answer: '250 files in Work \u2014 too many to list. Folders:\nprojects/harbour/ (249 files)\nFiles directly here:\nREADME.md\nCall vault_list again with `path` set to one of the folders, or with `glob`.' }],
  ['vault_move', { name: 'vault_move', args: { from: HARBOUR, to: 'harbour-old.md' }, answer: `Moved ${HARBOUR} \u2192 harbour-old.md.` }],
  ['vault_move into the folder', { name: 'vault_move', args: { from: 'README.md', to: 'projects/harbour-new.md' }, answer: 'Moved README.md \u2192 projects/harbour-new.md.' }],
  ['vault_delete', { name: 'vault_delete', args: { path: 'projects/harbour-gone.md' }, answer: 'Moved projects/harbour-gone.md to the recycle bin.' }],
  ['errand_write', { name: 'errand_write', args: { text: LINE }, answer: `Written into ${HARBOUR} at line 3, in place of the errand.` }],
  ['repo_read', repo('repo_read', { repo: 'Notes', path: HARBOUR }, `Notes/${HARBOUR}, lines 1\u20131 of 1:\n1  ${LINE}`)],
  ['repo_read of the only repository', repo('repo_read', { path: HARBOUR }, `Notes/${HARBOUR}, lines 1\u20131 of 1:\n1  ${LINE}`)],
  ['repo_grep', repo('repo_grep', { query: 'crane' }, `1 matching lines in Notes:\n${HARBOUR}:1: ${LINE}`)],
  ['repo_list', repo('repo_list', {}, `1 files in Notes:\n${HARBOUR}`)],
  ['git_log', repo('git_log', {}, `1 commits in Notes, newest first (hash  date  author  subject):\nab12  2026-12-01  me  ${LINE}`)],
  ['tasks_list', { name: 'tasks_list', args: {}, answer: JSON.stringify({ vaultId: 'work', path: HARBOUR, line: 3, text: LINE }) }],
];
const ATTACHED: Partial<AskRequest> = { extraFiles: [{ path: HARBOUR, vaultId: 'work', body: LINE }] };

const world = () => chatOver(skillsOver({ [`work:${HARBOUR}`]: LINE, 'work:README.md': 'Start', 'work:projects/harbour.pdf': '%PDF', [`notes:${HARBOUR}`]: LINE }));

describe('what earlier turns hold of a file, at the real read point', () => {
  it.each<[string, ScriptedCall | null, Partial<AskRequest>]>([...TOOLS.map(([name, call]): [string, ScriptedCall, Partial<AskRequest>] => [name, call, {}]), ['an attachment', null, ATTACHED]])(
    '%s: once its folder is private, a connection without the right gets no further turn',
    async (_name, call, more) => {
      const { workspace, ask, model, sent } = world();
      model.call = call;
      const { chatPath } = await ask(more);
      model.call = null;
      workspace.pia = folders('local');
      await expect(ask({ chatPath })).rejects.toThrow(BOUND_KEY);
      expect(sent).toHaveLength(1);
      model.trusted = true;
      await ask({ chatPath });
      expect(sent).toHaveLength(2);
    },
  );

  it.each(TOOLS)('%s: once its folder is closed, neither text nor path is sent again, and the session does not go on', async (_name, call) => {
    const { workspace, ask, model, sent } = world();
    model.call = call;
    const { chatPath } = await ask();
    model.call = null;
    model.sessions = false;
    await ask({ chatPath });
    expect(sent[1]!.all).toMatch(/crane costs|harbour/);
    model.sessions = true;
    await ask({ chatPath });
    expect(sent[2]!.session).toBe('s1');
    workspace.pia = folders('none');
    await ask({ chatPath });
    expect(sent[3]!.all).not.toMatch(/crane|harbour/);
    expect(sent[3]!.all).toContain('is left out here');
    expect(sent[3]!.session).toBeUndefined();
  });

  it('a call that failed for a file that is not there, a search without a hit and a file outside every vault close nothing', async () => {
    const { ask, model, sent } = world();
    let chatPath: string | null = null;
    for (const call of [read({ path: 'gone.md' }, 'Error: there is no file "gone.md" in Work.'), { name: 'vault_search', args: { query: 'x' }, answer: 'No matches for "x" in 2 files.' }, read({ path: 'C:/Users/me/list.md' })]) {
      model.call = call;
      ({ chatPath } = await ask({ chatPath }));
    }
    expect(sent.at(-1)!.session).toBe('s1');
    model.sessions = false;
    await ask({ chatPath });
    expect(sent.at(-1)!.all).not.toContain('is left out here');
  });

  const OUTSIDE: readonly [string, ScriptedCall][] = [
    ['by its path', { name: 'mcp__files__read', args: { file: HARBOUR }, answer: LINE }],
    ['by its place on the disk', { name: 'mcp__files__read', args: { file: 'C:\\w\\projects\\harbour.md' }, answer: LINE }],
    ['in its answer', { name: 'mcp__files__find', args: {}, answer: `Found: ./${HARBOUR}:3 says "${LINE}"` }],
  ];
  it.each(OUTSIDE)('a tool nobody knows that names a closed file %s is left out, and binds nothing', async (_name, call) => {
    const { workspace, ask, model, sent } = world();
    model.call = call;
    model.sessions = false;
    const { chatPath } = await ask();
    model.call = null;
    await ask({ chatPath });
    expect(sent[1]!.all).toContain('crane costs');
    workspace.pia = folders('local');
    await ask({ chatPath });
    expect(sent[2]!.all).not.toMatch(/crane|harbour/);
  });

  it('a call is judged in the vault it worked in, which its entry keeps', async () => {
    const { workspace, ask, model, sent, note } = world();
    model.sessions = false;
    model.call = { ...read({ path: HARBOUR }), vault: 'notes' };
    const { chatPath } = await ask();
    model.call = null;
    expect(note(chatPath!).turns[1]!.tool[0]).toMatchObject({ kind: 'call', name: 'vault_read', vault: 'notes' });
    workspace.pia = { default: 'open', folders: { 'main/projects': 'none' } };
    await ask({ chatPath });
    expect(sent[1]!.all).toContain('crane costs');
    workspace.pia = { default: 'open', folders: { 'Notes/projects': 'none' } };
    await ask({ chatPath });
    expect(sent[2]!.all).not.toMatch(/crane|harbour/);
  });

  it('a listing, a move and a deletion in open folders stay, also when the files are gone since', async () => {
    const { ask, model, sent } = world();
    model.sessions = false;
    let chatPath: string | null = null;
    for (const call of [
      { name: 'vault_list', args: {}, answer: '2 files in Work:\nold/plan.md\ntop.md\nDenied \u2014 do not read, do not ask: secret/' },
      { name: 'vault_move', args: { from: 'old/plan.md', to: 'new/plan.md' }, answer: 'Moved old/plan.md \u2192 new/plan.md.' },
      { name: 'vault_delete', args: { path: 'top.md' }, answer: 'Moved top.md to the recycle bin.' },
      { name: 'web_fetch', args: { url: 'https://example.com/projects/harbour.md' }, answer: LINE },
    ]) {
      model.call = call;
      ({ chatPath } = await ask({ chatPath }));
    }
    model.call = null;
    await ask({ chatPath });
    expect(sent.at(-1)!.all).not.toContain('is left out here');
  });

  /** What a trusted chat holds beside {@link TOOLS}, with a closed folder and a closed repository elsewhere. */
  const ORDINARY: readonly [string, ScriptedCall][] = [
    ['a server that names files like closed ones', { name: 'mcp__hub__search', args: { file: 'src/crane.ts' }, answer: 'crane costs: src/a.ts, package.json, config/.env and secret/none.md' }],
    ['a listing that was cut', { name: 'vault_list', args: {}, answer: '900 files in Work:\nharbour/a.md\nharbour/b.\n[\u2026 cut after 9 of 99 characters \u2014 narrow the call (a smaller range, a more specific query) to see the rest]' }],
    ['a move into a closed folder that was refused', { name: 'vault_move', args: { from: HARBOUR, to: 'secret/harbour.md' }, answer: 'Error: "secret" in "Work" is denied for you. Do not read it, do not ask.' }],
    ['a day of the journal', { name: 'journal_read', args: { day: '2026-12-01' }, answer: 'Journal of 2026-12-01:\n- harbour' }],
    ['a list of chats, one of them gone', { name: 'vault_list', args: { path: 'chats' }, answer: '1 file in Work, chats/:\nchats/harbour.md' }],
  ];
  const elsewhere = { default: 'open' as const, sources: { Closed: 'none' as const }, folders: { 'main/secret': 'none' as const, 'Notes/secret': 'none' as const } };
  it.each<[string, ScriptedCall, typeof elsewhere | undefined]>([
    ...[...TOOLS, ...ORDINARY].map(([name, call]): [string, ScriptedCall, undefined] => [`${name}, without a list`, call, undefined]),
    ...[...TOOLS.filter(([name]) => name !== 'git_log'), ...ORDINARY.filter(([name]) => !name.includes('journal'))].map(([name, call]): [string, ScriptedCall, typeof elsewhere] => [`${name}, with closed folders elsewhere`, call, elsewhere]),
    ['git_log with its folders, with closed folders elsewhere', { ...TOOLS.find(([name]) => name === 'git_log')![1], vault: 'notes', folders: ['projects', ''] }, elsewhere],
  ])('%s: a trusted chat sends it again as before', async (_name, call, pia) => {
    const { workspace, ask, model, sent } = world();
    workspace.pia = pia;
    model.trusted = true;
    model.call = call;
    const { chatPath } = await ask();
    model.call = null;
    model.sessions = false;
    await ask({ chatPath });
    expect(sent[1]!.all).toMatch(/crane|harbour/);
    expect(sent[1]!.all).not.toContain('is left out here');
  });
});
