import { describe, expect, it } from 'vitest';
import { textOf } from './comments.fixture';
import { documentHarness, plan, reader, thread } from '../document-comments.fixture';
import { VaultTools } from './vault-tools';

/** ADR-0163: the four comment tools over a document a plugin registered. */
const OPEN = 'C:/work/notes/projects/basket';
const CLAUDE = reader('Claude Code');
const SECRET = 'half a thought';

describe('what a tool sees of a registered document', () => {
  it('lists the documents with open comments, and reads one with who wrote what', async () => {
    const answered = thread('t1', {
      messages: [
        { id: 'a', author: 'Robert', at: '2026-12-25T10:00:00Z', text: 'Why two?', by: 'owner', sent: true },
        { id: 'b', author: 'Planner', at: '2026-12-25T10:05:00Z', text: 'They share it.', by: 'plugin' },
        { id: 'c', author: 'Cursor', at: '2026-12-25T10:06:00Z', text: 'Or three.', by: 'program' },
      ],
    });
    const { tools } = documentHarness([plan('one', OPEN, [answered]), plan('two', OPEN)]);
    const listed = textOf(await tools.call('vault_comments', {}, CLAUDE));
    expect(listed).toContain('plans://one: Plan one (1 open thread)');
    expect(listed).not.toContain('plans://two');
    const read = textOf(await tools.call('vault_comments', { path: 'plans://one' }, CLAUDE));
    expect(read).toContain('[thread t1] open · under "Goal", line 2: "a basket for two"');
    expect(read).toContain('Robert (the user, 2026-12-25T10:00:00Z): Why two?');
    expect(read).toContain('Planner (Drey, 2026-12-25T10:05:00Z): They share it.');
    expect(read).toContain('Cursor (a program, 2026-12-25T10:06:00Z): Or three.');
    expect(read).not.toContain('First the handle');
    expect(textOf(await tools.call('vault_comments', { path: 'plans://one', content: true }, CLAUDE))).toContain('--- Steps ---\nFirst the handle');
  });

  it('says where a passage is that the text no longer holds', async () => {
    const { tools } = documentHarness([plan('one', OPEN, [thread('t1', { quote: 'an iron cauldron of soup' }), thread('t2', { part: 'gone', heading: 'Risks' }), thread('t3', { part: '', quote: '' })])]);
    const read = textOf(await tools.call('vault_comments', { path: 'plans://one' }, CLAUDE));
    expect(read).toContain('[thread t1] open · detached, it was under "Goal"');
    expect(read).toContain('[thread t2] open · detached, it was under "Risks"');
    expect(read).toContain('[thread t3] open · whole document');
  });

  it('never shows, counts or takes an answer to what the user has not sent', async () => {
    const draft = thread('hidden', { sent: false, text: SECRET, quote: 'We build' });
    const { sent: _sent, ...unmarked } = thread('x').messages[0]!;
    const half = thread('half', { messages: [...thread('half').messages, { ...unmarked, id: 'late', text: SECRET }] });
    const harness = documentHarness([plan('drafts', OPEN, [draft]), plan('both', OPEN, [draft, half])]);
    const said = await Promise.all([
      harness.tools.call('vault_comments', {}, CLAUDE),
      harness.tools.call('vault_comments', { path: 'plans://drafts', resolved: true }, CLAUDE),
      harness.tools.call('vault_comments', { path: 'plans://both', resolved: true }, CLAUDE),
    ]);
    expect(textOf(said[0])).toContain('plans://both: Plan both (1 open thread)');
    expect(textOf(said[0])).not.toContain('plans://drafts');
    expect(textOf(said[1])).toBe('plans://drafts, Plan drafts, has no comments.');
    expect(said.map(textOf).join('\n')).not.toMatch(/half a thought|hidden/u);
    for (const id of ['hidden', 'hidden-m', 'late']) {
      const answer = await harness.tools.call('vault_comment_reply', { path: 'plans://both', thread: id, text: 'Hello' }, CLAUDE);
      expect(textOf(answer)).toBe(`Error: plans://both has no comment thread "${id}". List them with vault_comments.`);
    }
    expect(harness.asked).toEqual([]);
  });
});

describe('what a program may do', () => {
  it('comments and answers under the name of its key, marked as a program', async () => {
    const harness = documentHarness([plan('one', OPEN, [thread('t1')])]);
    const added = await harness.tools.call('vault_comment_add', { path: 'plans://one', quote: 'basket  for two', text: 'Say who carries it.', by: 'owner', sent: true }, CLAUDE);
    expect(textOf(added)).toBe('Opened thread new on plans://one, under "Goal", as Claude Code.');
    await harness.tools.call('vault_comment_reply', { path: 'plans://one', thread: 't1', text: 'Done.' }, CLAUDE);
    expect(harness.asked).toEqual([
      ['add', 'one', { part: 'goal', heading: 'Goal', quote: 'basket for two', author: 'Claude Code', text: 'Say who carries it.', by: 'program' }],
      ['reply', 'one', 't1', { author: 'Claude Code', text: 'Done.', by: 'program' }],
    ]);
  });

  it('is told when its passage names no one place', async () => {
    const harness = documentHarness([plan('one', OPEN)]);
    const twice = await harness.tools.call('vault_comment_add', { path: 'plans://one', quote: 'the handle', text: 'x' }, CLAUDE);
    expect(textOf(twice)).toContain('stands more than once in the document');
    const none = await harness.tools.call('vault_comment_add', { path: 'plans://one', quote: 'a spoon', text: 'x' }, CLAUDE);
    expect(textOf(none)).toContain('is not in the document');
    expect(harness.asked).toEqual([]);
  });

  it('resolves what it began, and nothing of anybody else', async () => {
    const own = thread('own', { messages: [{ id: 'o', author: 'Claude Code', at: '2026-12-25T10:00:00Z', text: 'Mine', by: 'program' }] });
    const other = thread('other', { messages: [{ id: 'p', author: 'Cursor', at: '2026-12-25T10:00:00Z', text: 'Its', by: 'program' }] });
    // The user may be called like the program.
    const namesake = thread('namesake', { messages: [{ id: 'q', author: 'Claude Code', at: '2026-12-25T10:00:00Z', text: 'His', by: 'owner', sent: true }] });
    const harness = documentHarness([plan('one', OPEN, [own, other, namesake])]);
    for (const id of ['other', 'namesake']) {
      expect((await harness.tools.call('vault_comment_resolve', { path: 'plans://one', thread: id }, CLAUDE)).isError).toBe(true);
    }
    expect(textOf(await harness.tools.call('vault_comment_resolve', { path: 'plans://one', thread: 'own' }, CLAUDE))).toBe('Thread own on plans://one is resolved.');
    expect(harness.asked).toEqual([['resolve', 'one', 'own', true, { author: 'Claude Code', by: 'program' }]]);
  });
});

describe('the one read point', () => {
  const closed = [plan('denied', 'C:/work/notes/closed/x', [thread('t')]), plan('private', 'C:/work/notes/diary', [thread('t')]), plan('elsewhere', 'C:/work/other', [thread('t')]), plan('unknown', null, [thread('t')])];

  it('closes a document whose folder is closed, *Private* or unknown, and answers as if there were none', async () => {
    const harness = documentHarness(closed);
    expect(textOf(await harness.tools.call('vault_comments', {}, CLAUDE))).toContain('No document besides the notes has open comments.');
    const answers = await Promise.all(
      [...closed.map(({ id }) => id), 'missing'].flatMap((id) => [
        harness.tools.call('vault_comments', { path: `plans://${id}` }, CLAUDE).then((answer) => textOf(answer).replace(id, 'ID')),
        harness.tools.call('vault_comment_reply', { path: `plans://${id}`, thread: 't', text: 'x' }, CLAUDE).then((answer) => textOf(answer).replace(id, 'ID')),
      ]),
    );
    expect(new Set(answers)).toEqual(new Set(['Error: no document "plans://ID" takes comments from you. vault_comments without a path lists those that do.']));
    expect(harness.asked).toEqual([]);
  });

  it('lets a reader of *Private* in, and binds its conversation', async () => {
    const harness = documentHarness(closed);
    const read = await harness.tools.call('vault_comments', { path: 'plans://private' }, reader('Assistant', true));
    expect(read.private).toBe(true);
    expect(textOf(read)).toContain('words of t');
    expect((await harness.tools.call('vault_comments', { path: 'plans://denied' }, reader('Assistant', true))).isError).toBe(true);
  });

  it('asks before a conversation that read *Private* writes elsewhere, and writes on the document as it is after the answer', async () => {
    const harness = documentHarness([plan('one', OPEN, [thread('t1')])], { agrees: () => ((harness.documents = [plan('one', OPEN)]), true) });
    const bound = { ...reader('Assistant', true), bound: () => true };
    const late = await harness.tools.call('vault_comment_reply', { path: 'plans://one', thread: 't1', text: 'x' }, bound);
    expect(harness.questions).toEqual([{ tool: 'vault_comment_reply', reason: 'private-read' }]);
    expect(textOf(late)).toContain('has no comment thread');
    expect(harness.asked).toEqual([]);
  });
});

describe('the four tools', () => {
  it('stay four, and name other documents only where a plugin can register one', () => {
    const { tools, registry } = documentHarness([]);
    const names = tools.list().map(({ name }) => name).filter((name) => name.startsWith('vault_comment'));
    expect(names).toEqual(['vault_comments', 'vault_comment_add', 'vault_comment_reply', 'vault_comment_resolve']);
    expect(tools.list().find(({ name }) => name === 'vault_comments')?.inputSchema.required).toEqual([]);
    expect(registry).toBeDefined();
    const without = new VaultTools({ vault: { listVaults: () => [], getActiveVaultId: () => null }, getConfig: () => ({ mcp: { yolo: false } }) } as never);
    expect(without.list().find(({ name }) => name === 'vault_comments')?.inputSchema.required).toEqual(['path']);
  });

  it('forget the documents of a plugin that is gone', async () => {
    const harness = documentHarness([]);
    const release = harness.registry.register('late', { list: async () => [plan('a', OPEN, [thread('t')])], read: async () => plan('a', OPEN, [thread('t')]) } as never);
    expect(textOf(await harness.tools.call('vault_comments', {}, CLAUDE))).toContain('late://a');
    release();
    expect(textOf(await harness.tools.call('vault_comments', {}, CLAUDE))).not.toContain('late://a');
  });
});
