import { describe, expect, it } from 'vitest';
import { textOf } from './comments.fixture';
import { documentHarness, plan, reader, thread, type DocumentHarness } from '../document-comments.fixture';
import type { CommentDocumentSource } from '../comment-documents';

/** ADR-0163: whatever a plugin gives or throws, the tools go on and its words stay in the log. */
const OPEN = 'C:/work/notes/projects/basket';
const CLAUDE = reader('Claude Code');
const SECRET = 'half a thought';
const LIMIT = 40;
const never = (): Promise<never> => new Promise(() => undefined);

/** Beside the documents of the harness (`plans`), a plugin that does as told. */
function beside(over: Partial<Record<keyof CommentDocumentSource, unknown>>): DocumentHarness {
  const harness = documentHarness([plan('one', OPEN, [thread('t1')])], { limitMs: LIMIT });
  const bad = plan('x', OPEN, [thread('t1', { messages: [{ id: 'o', author: 'Claude Code', at: '', text: 'Mine', by: 'program' }] })]);
  const source = { list: async () => [bad], read: async () => bad, add: never, reply: never, resolve: never, ...over };
  harness.registry.register('bad', source as unknown as CommentDocumentSource);
  return harness;
}

const WRITES = [
  ['add', 'vault_comment_add', { quote: 'a basket', text: 'x' }],
  ['reply', 'vault_comment_reply', { thread: 't1', text: 'x' }],
  ['resolve', 'vault_comment_resolve', { thread: 't1' }],
] as const;

describe('a plugin that fails while it keeps a comment', () => {
  const failures: readonly (readonly [string, () => unknown, RegExp, string])[] = [
    ['throws', () => { throw new Error(SECRET); }, /may or may not have been kept/u, SECRET],
    ['rejects', () => Promise.reject(new Error(SECRET)), /may or may not have been kept/u, SECRET],
    ['refuses in its own words', async () => ({ kept: false, reason: SECRET }), /did not take this/u, SECRET],
    ['answers in another form', async () => SECRET, /may or may not have been kept/u, 'no valid "kept"'],
    ['never answers', never, /may or may not have been kept/u, 'no answer within'],
  ];

  it.each(failures)('%s: the program gets a sentence of ours, the user the reason', async (_name, answer, said, logged) => {
    for (const [method, tool, args] of WRITES) {
      const harness = beside({ [method]: answer });
      const result = await harness.tools.call(tool, { path: 'bad://x', ...args }, CLAUDE);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(said);
      expect(textOf(result)).not.toContain(SECRET);
      expect(harness.log).toEqual([expect.stringContaining(logged)]);
      expect(harness.log[0]).toContain(`"bad"`);
    }
  });

  it('is told when the caller gives up, and so is the caller', async () => {
    const caller = new AbortController();
    let own: AbortSignal | undefined;
    const harness = beside({ reply: (...said: unknown[]) => ((own = said.at(-1) as AbortSignal), caller.abort(), never()) });
    await expect(harness.tools.call('vault_comment_reply', { path: 'bad://x', thread: 't1', text: 'x' }, { ...CLAUDE, signal: caller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(own?.aborted).toBe(true);
  });
});

describe('a comment whose time is over while the plugin still keeps it', () => {
  const twoDocuments = (keep: () => unknown): DocumentHarness => {
    const documents = [plan('x', OPEN, [thread('t1')]), plan('y', OPEN, [thread('t1')])];
    return beside({ list: async () => documents, read: async (id: string) => documents.find((one) => one.id === id), reply: keep });
  };
  const reply = async (harness: DocumentHarness, id: string, options = CLAUDE): Promise<string> =>
    textOf(await harness.tools.call('vault_comment_reply', { path: `bad://${id}`, thread: 't1', text: 'x' }, options));

  it('is not sent again before that one is settled, and holds up no other document', async () => {
    const waiting: (() => void)[] = [];
    let isSlow = true;
    const harness = twoDocuments(() => (isSlow ? new Promise((done) => waiting.push(() => done({ kept: true, thread: 't1' }))) : { kept: true, thread: 't1' }));
    expect(await reply(harness, 'x')).toMatch(/may or may not have been kept/u);
    isSlow = false;
    expect(await reply(harness, 'x')).toMatch(/still being kept/u);
    expect(await reply(harness, 'y')).toContain('Replied in thread');
    expect(waiting).toHaveLength(1);
    waiting[0]!();
    await Promise.resolve();
    expect(await reply(harness, 'x')).toContain('Replied in thread');
  });

  it('holds the document too when the caller gave up, and until the plugin is loaded again', async () => {
    const caller = new AbortController();
    const harness = twoDocuments(() => (caller.abort(), never()));
    await expect(reply(harness, 'x', { ...CLAUDE, signal: caller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(await reply(harness, 'x')).toMatch(/still being kept.*loaded again/u);
    const document = plan('x', OPEN, [thread('t1')]);
    harness.registry.register('bad', { list: async () => [document], read: async () => document, reply: async () => ({ kept: true, thread: 't1' }) } as unknown as CommentDocumentSource);
    expect(await reply(harness, 'x')).toContain('Replied in thread');
  });
});

describe('a plugin that fails while it is read', () => {
  const failures: readonly (readonly [string, Partial<Record<keyof CommentDocumentSource, unknown>>])[] = [
    ['never lists', { list: never }],
    ['throws at once', { list: () => { throw new Error(SECRET); } }],
    ['lists no list', { list: async () => ({ length: 1 }) }],
    ['lists something else', { list: async () => [null, { id: 7 }, { id: 'a\nb', title: 'x', folder: OPEN }] }],
    ['never reads', { read: never }],
    ['reads half a document', { read: async () => ({ id: 'x', title: 'x', folder: OPEN }) }],
    ['holds a thread without messages', { read: async () => ({ ...plan('x', OPEN), threads: [{ id: 't' }] }) }],
    ['has no methods', { list: undefined }],
  ];

  it.each(failures)('%s: the others are listed all the same', async (_name, over) => {
    const harness = beside(over);
    const listed = textOf(await harness.tools.call('vault_comments', {}, CLAUDE));
    expect(listed).toContain('plans://one: Plan one (1 open thread)');
    expect(listed).not.toContain('bad://');
    expect(harness.log.length).toBeGreaterThan(0);
    const read = await harness.tools.call('vault_comments', { path: 'bad://x' }, CLAUDE);
    expect(textOf(read)).toBe('Error: no document "bad://x" takes comments from you. vault_comments without a path lists those that do.');
  });

  it('keeps the right documents of a list that holds a wrong one', async () => {
    const harness = beside({ list: async () => [{ id: 7 }, plan('x', OPEN)] });
    expect(textOf(await harness.tools.call('vault_comments', {}, CLAUDE))).toContain('bad://x');
  });
});

describe('the folder comes first', () => {
  it('never asks a plugin for a document whose folder is closed, nor for one it does not list', async () => {
    const asked: string[] = [];
    const closed = [plan('denied', 'C:/work/notes/closed/x', [thread('t')]), plan('private', 'C:/work/notes/diary', [thread('t')]), plan('unknown', null, [thread('t')])];
    const harness = beside({ list: async () => closed, read: async (id: string) => (asked.push(id), closed.find((one) => one.id === id) ?? plan(id, OPEN, [thread('t')])) });
    await harness.tools.call('vault_comments', {}, CLAUDE);
    for (const id of ['denied', 'private', 'unknown', 'missing']) {
      expect((await harness.tools.call('vault_comments', { path: `bad://${id}` }, CLAUDE)).isError).toBe(true);
    }
    expect(asked).toEqual([]);
  });

  it('is judged again as the document itself names it', async () => {
    const harness = beside({ read: async () => plan('x', 'C:/work/notes/closed/x', [thread('t')]) });
    expect((await harness.tools.call('vault_comments', { path: 'bad://x' }, CLAUDE)).isError).toBe(true);
  });

  it('binds the conversation only to a *Private* document that the list names', async () => {
    const quiet = documentHarness([plan('quiet', 'C:/work/notes/diary'), plan('open', OPEN, [thread('t')])]);
    expect((await quiet.tools.call('vault_comments', {}, reader('Assistant', true))).private).not.toBe(true);
    const named = documentHarness([plan('named', 'C:/work/notes/diary', [thread('t')])]);
    expect((await named.tools.call('vault_comments', {}, reader('Assistant', true))).private).toBe(true);
  });
});

describe('a passage that stands twice', () => {
  const twice = (occurrence?: number, text?: string): DocumentHarness => {
    const document = plan('one', OPEN, [thread('t1', { part: 'steps', heading: 'Steps', quote: 'the handle', ...(occurrence === undefined ? {} : { occurrence }) })]);
    return documentHarness([{ ...document, texts: [{ part: 'steps', heading: 'Steps', text: text ?? 'First the handle,\nthen the handle again.' }] }]);
  };
  const read = async (harness: DocumentHarness): Promise<string> => textOf(await harness.tools.call('vault_comments', { path: 'plans://one' }, CLAUDE));

  it('is told by the line the user meant, and as detached once that one is gone', async () => {
    expect(await read(twice(2))).toContain('under "Steps", line 2: "the handle"');
    expect(await read(twice(1))).toContain('under "Steps", line 1: "the handle"');
    expect(await read(twice(2, 'First the handle,\nthen nothing.'))).toContain('detached, it was under "Steps"');
  });

  it('is refused from a program that does not say which, as in a note', async () => {
    const harness = twice();
    expect(textOf(await harness.tools.call('vault_comment_add', { path: 'plans://one', quote: 'the handle', text: 'x' }, CLAUDE))).toContain('stands more than once');
    expect(harness.asked).toEqual([]);
  });
});
