import { describe, expect, it } from 'vitest';
import { createI18n, loadCatalog } from '../../../../shared/i18n';
import { readNote, stepIcon, stepKind, stepMeta, stepSubject, stepSummary, stepTarget, stepVerb } from './tool-steps';

// req-939: the words come from the base's catalog, as the host hands them in.
const i18n = createI18n({ locale: 'en', catalog: loadCatalog('en') });
const t = i18n.t.bind(i18n);

describe('tool steps (req-417)', () => {
  it('summarizes the work between two replies as the board does', () => {
    expect(stepSummary(t, ['vault_read', 'vault_search', 'vault_read'])).toBe('Read 2 files · Searched the workspace');
    expect(stepSummary(t, ['vault_comments', '__suggested'])).toBe('Read comments · Suggested 1 change');
    expect(stepSummary(t, ['mcp__git__log'])).toBe('git · log');
    expect([stepSummary(t, ['garden_look']), stepVerb(t, 'garden_look', 'running')]).toEqual(['Garden look', 'Garden look']);
  });

  it('names a step by icon, verb and the file it touched', () => {
    expect([stepIcon('vault_read'), stepVerb(t, 'vault_read'), stepTarget({ path: 'projekte/Game brief.md' })]).toEqual(['file-text', 'Read', 'Game brief.md']);
    expect(stepTarget('{"path":"a/b.md"}')).toBe('b.md');
    expect(stepTarget({ query: 'x' })).toBeNull();
    expect([stepSubject('vault_search', { query: 'x' }), stepSubject('errand_write', { text: 'um 12:40' })]).toEqual(['query: x', '']);
    expect(stepIcon('something_new')).toBe('circle-check');
  });

  it('tells looking for a file from listing, and names what was looked at', () => {
    const row = (name: string, args: unknown): unknown[] => ((kind) => [stepIcon(kind), stepVerb(t, kind), stepTarget(args)])(stepKind(name, undefined, args));
    expect(row('vault_list', { glob: '**/*harbour-invoice.pdf' })).toEqual(['search', 'Looked for', 'harbour-invoice.pdf']);
    expect(row('vault_list', '{"glob":"harbour*"}')).toEqual(['search', 'Looked for', 'harbour']);
    expect(row('vault_list', { glob: '**/*.png' })).toEqual(['list', 'Listed', null]);
    expect(row('vault_look', { path: 'a/b.png' })).toEqual(['eye', 'Looked at', 'b.png']);
    expect(stepSummary(t, ['__sought', 'vault_look', 'vault_look'])).toBe('Looked for 1 file · Looked at 2 files');
    expect(stepSummary(t, [stepKind('vault_search', '', { query: 'ferry', chats: true }), stepKind('vault_search', '', { query: 'ferry' })])).toBe('Searched earlier chats · Searched the workspace');
  });

  it('names a picture of the web by its site and its file, and a page by its site', () => {
    const args = { page: 'https://fjord.example/trips/thisted?k=1', picture: '/img/evening.jpg?w=1600' };
    expect([stepSubject('web_picture', args), stepSubject('web_picture', { page: args.page })]).toEqual(['fjord.example/evening.jpg', 'fjord.example']);
    expect(stepMeta(t, 'web_picture', 'Not shown to you: m cannot see pictures.')).toBe('not sent');
    expect([stepVerb(t, 'vault_insert_picture'), stepSubject('vault_insert_picture', { ...args, path: 'trips/plan.md' })]).toEqual(['Picture for', 'plan.md']);
    expect(stepSummary(t, ['web_picture', 'vault_insert_picture'])).toBe('Looked at 1 picture of the web · Inserted 1 picture');
  });

  it('says that a guide was read', () => {
    expect(stepSummary(t, ['guide_read'])).toBe('Read a guide');
    expect(stepSummary(t, ['guide_read', 'guide_read'])).toBe('Read 2 guides');
    expect([stepIcon('guide_read'), stepVerb(t, 'guide_read')]).toEqual(['book-open', 'Read a guide']);
  });

  it('counts an edit that waits as a suggestion as "Suggested"', () => {
    expect(stepKind('vault_edit', 'Edited a.md: 1 replacement at line 3. It is not written into the note: it waits as 1 suggestion ("A").')).toBe('__suggested');
    expect(stepKind('vault_edit', 'Edited a.md: 1 replacement at line 3. It is not written into the note: it waits as one change in 2 places ("A", "B") for the owner to accept, reject or answer in one click.')).toBe('__suggested');
    expect(stepKind('vault_edit', 'Edited a.md: 1 replacement at line 3. It is not written into the note: it rewrote your open change in thread t1 in place — one change at "A", and its reason is your why.')).toBe('__suggested');
    expect(stepKind('vault_edit', 'Edited a.md: 1 replacement at line 3. It matches the note as it is — nothing new waits for the owner.')).toBe('vault_edit');
    expect(stepKind('vault_edit', 'Edited a.md: 1 replacement at line 3.')).toBe('vault_edit');
    expect(stepVerb(t, '__suggested')).toBe('Suggested');
  });

  it('turns a vault_read result into the note the row opens, numbered from its first line', () => {
    const result = ['14: ## Gameplay loop', '15: ', '16: A round starts.', '[projekte/Game brief.md — lines 14–16 of 48. Continue with start_line=17.]'].join('\n');
    expect(readNote('vault_read', { path: 'projekte/Game brief.md' }, result)).toEqual({
      note: { name: 'Game brief.md', text: '## Gameplay loop\n\nA round starts.', firstLine: 14 },
      meta: '3 lines',
    });
    expect(readNote('vault_read', {}, 'Error: there is no file')).toBeNull();
    expect(readNote('vault_search', {}, '1: x')).toBeNull();
  });
});

describe('the tool row of a question card (req-810)', () => {
  it('reads as a question asked, with its question where a read names its file', () => {
    expect([stepVerb(t, 'question'), stepIcon('question')]).toEqual(['Asked', 'message-square']);
    expect(stepTarget('{"question":"Platform — macOS, Linux, or both?","options":["macOS","Linux"]}')).toBe('Platform — macOS, Linux, or both?');
    expect(stepTarget('{"question":"","options":["a","b"]}')).toBeNull();
    expect(stepTarget('{"path":"notes/a.md","question":"x"}')).toBe('a.md'); // a file still wins
    expect(stepTarget('{not json')).toBeNull();
  });
});

describe('stepMeta', () => {
  it('reads the open thread count of a comment read', () => {
    expect(stepMeta(t, 'vault_comments', 'Comments on a.md — 2 threads:\n\n[thread c1] …')).toBe('2 open');
    expect(stepMeta(t, 'vault_comments', 'Comments on plans://one, Plan one: 3 threads:\n\n[thread c1] …')).toBe('3 open');
    expect(stepMeta(t, 'vault_comments', 'a.md has no open comments.')).toBe('0 open');
    expect(stepMeta(t, 'vault_read', '1: x')).toBeNull();
  });

  it('names the pages of a PDF that were read, whose text is no numbered note', () => {
    const pages = '[page 1]\n2026: a year\n\n[page 2]\nend\n[paper.pdf, "On: pages 7 to 8 of 9.": pages 1 to 2 of 24. Continue with start_page=3.]';
    expect(stepMeta(t, 'vault_read', pages)).toBe('pages 1 to 2');
    expect(readNote('vault_read', { path: 'paper.pdf' }, pages)).toBeNull();
    expect(stepMeta(t, 'web_fetch', '<untrusted>\n[page 3]\nx\n[https://a.example/p.pdf: page 3 of 3.]\n</untrusted>')).toBe('page 3');
    expect(stepMeta(t, 'vault_read', '1: [x: pages 1 to 2 of 3.]')).toBeNull();
  });

  it('counts the rows of a workbook that were read', () => {
    const rows = '[sheet "Costs": filled to column B, row 2]\n1 | A: Item | B: Euro\n2 | A: Boat | B: 40\n[costs.xlsx: 1 sheet, "Costs".]';
    expect(stepMeta(t, 'vault_read', rows)).toBe('2 rows');
    expect(readNote('vault_read', { path: 'costs.xlsx' }, rows)).toBeNull();
  });
});
