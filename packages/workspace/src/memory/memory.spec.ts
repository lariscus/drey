import { describe, expect, it } from 'vitest';
import {
  MEMORY_BODY_MAX,
  MEMORY_INDEX_MAX_CHARS,
  MEMORY_INDEX_MAX_LINES,
  entryOfDraft,
  isMemoryId,
  memoryIdFor,
  memoryIndexOf,
  memoryOrder,
  parseMemoryEntry,
  serializeMemoryEntry,
  type MemoryEntry,
} from '../index';

const draft = { title: 'vitest needs jsdom for canvas specs', body: 'A canvas spec fails under node.\nAdd the jsdom environment line.', source: { kind: 'run' as const, ticket: 'T-0042', run: 'r-1', date: '2026-12-07' } };

describe('the workspace memory format (req-701)', () => {
  it('writes and reads an insight back unchanged', () => {
    const entry = entryOfDraft('2026-12-07-vitest-needs-jsdom', draft);
    const text = serializeMemoryEntry(entry);
    expect(text).toContain('title: vitest needs jsdom for canvas specs');
    expect(text).toContain('used: 0');
    expect(parseMemoryEntry(entry.id, text, '2000-01-01')).toEqual(entry);
  });

  it('keeps keys it does not know and reads the use fields of a later version', () => {
    const raw = '---\ntitle: Ball speed\nsource: pia\ncreated: 2026-12-01\nused: 4\nuseful: 3\nlast-used: 2026-12-05\nmerged-from: [a, b]\n---\n\nThe ball moves 3 px per frame.\n';
    const entry = parseMemoryEntry('2026-12-01-ball-speed', raw, '2000-01-01');
    expect(entry.use).toEqual({ used: 4, useful: 3, lastUsed: '2026-12-05' });
    expect(entry.extra).toEqual({ 'merged-from': ['a', 'b'] });
    const again = parseMemoryEntry(entry.id, serializeMemoryEntry({ ...entry, title: 'Ball speed, measured' }), '2000-01-01');
    expect(again.extra).toEqual({ 'merged-from': ['a', 'b'] });
    expect(again.use.used).toBe(4);
  });

  it('reads a file without frontmatter as an owner insight titled by its first line', () => {
    const entry = parseMemoryEntry('note', 'Run the build twice.\nThe first one warms the cache.', '2026-12-07');
    expect(entry.title).toBe('Run the build twice.');
    expect(entry.source).toEqual({ kind: 'owner', date: '2026-12-07' });
  });

  it('cuts a long text of a session between characters, and reads a long file whole', () => {
    const long = `${'x'.repeat(MEMORY_BODY_MAX - 2)}\u{1F600}and more`;
    const cut = entryOfDraft('x', { ...draft, body: long }).body;
    expect(cut).toBe(`${'x'.repeat(MEMORY_BODY_MAX - 2)}…`);
    expect(parseMemoryEntry('x', `---\ntitle: T\n---\n\n${long}\n`, '2000-01-01').body).toBe(long);
  });

  it('reads a long title whole, and cuts it only in the index', () => {
    const title = 'w'.repeat(260);
    const entry = parseMemoryEntry('x', `---\ntitle: ${title}\n---\n\nWhy.\n`, '2026-12-01');
    expect(entry.title).toBe(title);
    expect(memoryIndexOf([entry], '2026-12-01').text).not.toContain('w'.repeat(200));
  });

  it.each(['\n', ' ', '\uFEFF', '\uFEFF\r\n \n'])('reads the header also behind %j', (before) => {
    expect(parseMemoryEntry('x', `${before}---\ntitle: T\nsource: run\n---\n\nWhy.\n`, '2026-12-01')).toMatchObject({ title: 'T', body: 'Why.', source: { kind: 'run' } });
  });

  it('names for whom an insight is, and a file that does not stays as it was (ADR-0166)', () => {
    const entry = entryOfDraft('x', { ...draft, roles: ['architect', 'planner'] });
    const text = serializeMemoryEntry(entry);
    expect(text).toContain('roles:\n  - architect\n  - planner\n');
    expect(parseMemoryEntry('x', text, '2000-01-01')).toEqual(entry);
    const rolesIn = (line: string) => parseMemoryEntry('x', `---\ntitle: T\n${line}---\n\nT\n`, '2000-01-01').roles;
    expect(rolesIn('')).toBeUndefined();
    expect(rolesIn('roles: planner\n')).toEqual(['planner']);
    expect(rolesIn('roles: [tester, boss, architect]\n')).toEqual(['architect', 'tester']);
    expect(rolesIn('roles: [boss]\n')).toEqual([]);
    expect(rolesIn('roles:\n')).toEqual([]);
  });

  it('mints ids from the date and the title, unique in the folder', () => {
    const taken = new Set(['2026-12-07-ball-speed']);
    expect(memoryIdFor('Ball speed!', '2026-12-07', taken)).toBe('2026-12-07-ball-speed-2');
    expect(memoryIdFor('???', '2026-12-07', new Set())).toBe('2026-12-07-insight');
    expect(isMemoryId('2026-12-07-ball-speed')).toBe(true);
    expect(isMemoryId('../index')).toBe(false);
  });

  it('builds a capped index, a new insight first', () => {
    const entries: MemoryEntry[] = Array.from({ length: MEMORY_INDEX_MAX_LINES + 20 }, (_, n) =>
      entryOfDraft(`2026-01-01-e${String(n).padStart(3, '0')}`, { ...draft, title: `insight ${n}`, source: { kind: 'run', ticket: 'T-1', date: '2026-01-01' } }),
    );
    entries.push(entryOfDraft('2026-12-07-newest', draft));
    const index = memoryIndexOf(entries, '2026-12-07');
    expect(index.total).toBe(entries.length);
    expect(index.shown).toBe(MEMORY_INDEX_MAX_LINES);
    expect(index.text.length).toBeLessThanOrEqual(MEMORY_INDEX_MAX_CHARS);
    expect(index.text.split('\n')[2]).toBe('- 2026-12-07-newest: vitest needs jsdom for canvas specs (T-0042, 2026-12-07)');
  });

  it('reads a milestone-650 file unchanged and keeps a dream as its source', () => {
    const raw = '---\ntitle: Old one\nsource: run\nticket: T-0001\nrun: r-9\ncreated: 2026-12-01\nused: 0\nuseful: 0\n---\n\nText.\n';
    const entry = parseMemoryEntry('2026-12-01-old-one', raw, '2000-01-01');
    expect(serializeMemoryEntry(entry)).toBe(raw);
    const merged = parseMemoryEntry('m', '---\ntitle: M\nsource: dream\ncreated: 2026-12-07\n---\n\nT\n', '2000-01-01');
    expect(merged.source.kind).toBe('dream');
  });

  it('orders new insights first, then by useful, used and last use', () => {
    const at = (id: string, date: string, used: number, useful: number, lastUsed?: string): MemoryEntry => ({
      ...entryOfDraft(id, { ...draft, title: id, source: { kind: 'run', date } }),
      use: { used, useful, ...(lastUsed === undefined ? {} : { lastUsed }) },
    });
    const order = memoryOrder([at('old-plain', '2026-10-01', 0, 0), at('old-used', '2026-10-01', 5, 0, '2026-12-01'), at('old-useful', '2026-10-02', 1, 2), at('new', '2026-12-05', 0, 0)], '2026-12-07');
    expect(order.map((e) => e.id)).toEqual(['new', 'old-useful', 'old-used', 'old-plain']);
  });
});
