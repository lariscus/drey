import { FakeCompanionFiles } from '../ports/companion-files.fake';
import type { ProposedLine } from '../core/memory-store';
import { FileMemoryStore } from './file-memory-store';
import { MEMORY_LINES_MAX } from './memory-file';

const PATHS = { memory: 'personas/pia/memory.md', focus: 'personas/pia/focus.md', state: 'personas/pia/companion-state.json' };

function lineOf(text: string, ticket: string | null = null): ProposedLine {
  return { text, source: 'conversation 2026-11-25', ticket, model: 'qwen3' };
}

function setUp(start = '2026-11-25T09:00:00.000Z'): { files: FakeCompanionFiles; store: FileMemoryStore; clock: { now: Date } } {
  const files = new FakeCompanionFiles();
  const clock = { now: new Date(start) };
  return { files, clock, store: new FileMemoryStore({ files, paths: PATHS, now: () => clock.now }) };
}

describe('FileMemoryStore — the standing memory card', () => {
  it('stands three lines proposed at different times on one card, never a second', async () => {
    const { store, clock } = setUp();
    await store.propose(lineOf('The owner reviews in the morning.'), '2026-11-25');
    clock.now = new Date('2026-11-25T13:00:00.000Z');
    await store.propose(lineOf('CSV exports keep their columns.', 'T-0042'), '2026-11-25');
    clock.now = new Date('2026-11-25T18:00:00.000Z');
    const card = await store.propose(lineOf('Short answers first.'), '2026-11-25');
    expect(card.lines.map((line) => line.id)).toEqual(['l-1', 'l-2', 'l-3']);
    expect(card.lines.map((line) => line.at)).toEqual(['2026-11-25T09:00:00.000Z', '2026-11-25T13:00:00.000Z', '2026-11-25T18:00:00.000Z']);
    expect(await store.card()).toEqual(card);
  });

  it('writes exactly the two accepted lines to memory.md and keeps the third on the card', async () => {
    const { store, files } = setUp();
    await store.propose(lineOf('The owner reviews in the morning.'), '2026-11-25');
    await store.propose(lineOf('CSV exports keep their columns.', 'T-0042'), '2026-11-25');
    await store.propose(lineOf('Short answers first.'), '2026-11-25');
    const outcome = await store.confirm(['l-1', 'l-2']);
    expect(outcome.written.map((line) => line.id)).toEqual(['l-1', 'l-2']);
    expect(files.texts.get(PATHS.memory)).toBe(
      '# Memory\n\n- 2026-11-25 · — · pia/qwen3 · The owner reviews in the morning.\n- 2026-11-25 · T-0042 · pia/qwen3 · CSV exports keep their columns.\n',
    );
    expect(outcome.card?.lines.map((line) => line.text)).toEqual(['Short answers first.']);
    expect((await store.card())?.lines.map((line) => line.id)).toEqual(['l-3']);
  });

  it('nothing reaches memory.md before a confirm', async () => {
    const { store, files } = setUp();
    await store.propose(lineOf('A lesson.'), '2026-11-25');
    expect(files.texts.has(PATHS.memory)).toBe(false);
  });

  it('drops a rejected line without writing it; the last line leaving closes the card', async () => {
    const { store, files } = setUp();
    await store.propose(lineOf('Keep me.'), '2026-11-25');
    await store.propose(lineOf('Drop me.'), '2026-11-25');
    expect((await store.reject(['l-2']))?.lines.map((line) => line.text)).toEqual(['Keep me.']);
    expect(files.texts.has(PATHS.memory)).toBe(false);
    expect(await store.reject(['l-1'])).toBeNull();
    expect(await store.card()).toBeNull();
  });

  it('moves the card into the next day across midnight, lines unchanged, and a new line joins it there', async () => {
    const { store } = setUp();
    const before = await store.propose(lineOf('One.'), '2026-11-25');
    const moved = await store.carryTo('2026-11-26');
    expect(moved).toEqual({ day: '2026-11-26', lines: before.lines });
    const after = await store.propose(lineOf('Two.'), '2026-11-27');
    expect(after.day).toBe('2026-11-26');
    expect(after.lines.map((line) => line.id)).toEqual(['l-1', 'l-2']);
    expect(await store.carryTo('2026-11-28')).toEqual({ ...after, day: '2026-11-28' });
  });

  it('opens a new card on the given day after the old one closed; line ids are never reused', async () => {
    const { store } = setUp();
    await store.propose(lineOf('One.'), '2026-11-25');
    await store.confirm(['l-1']);
    const card = await store.propose(lineOf('Two.'), '2026-11-26');
    expect(card).toMatchObject({ day: '2026-11-26', lines: [{ id: 'l-2' }] });
  });

  it('a second confirm of the same line writes nothing more', async () => {
    const { store, files } = setUp();
    await store.propose(lineOf('Once.'), '2026-11-25');
    await store.confirm(['l-1']);
    expect((await store.confirm(['l-1'])).written).toEqual([]);
    expect(files.texts.get(PATHS.memory)?.match(/Once\./g)).toHaveLength(1);
  });

  it('a failed memory.md write leaves the lines on the card', async () => {
    const { store, files } = setUp();
    await store.propose(lineOf('Stay.'), '2026-11-25');
    files.failNextWriteOf = PATHS.memory;
    await expect(store.confirm(['l-1'])).rejects.toThrow('disk full');
    expect((await store.card())?.lines.map((line) => line.id)).toEqual(['l-1']);
  });

  it('a failed state write after memory.md keeps the lines on the card, and the retried confirm writes them once (req-551)', async () => {
    const { store, files, clock } = setUp();
    await store.propose(lineOf('Once only.', 'T-0042'), '2026-11-25');
    await store.propose(lineOf('Stays on the card.'), '2026-11-25');
    files.failNextWriteOf = PATHS.state;
    await expect(store.confirm(['l-1'])).rejects.toThrow('disk full');
    // memory.md was written first: the line is kept, the card still holds it.
    expect(files.texts.get(PATHS.memory)).toBe('# Memory\n\n- 2026-11-25 · T-0042 · pia/qwen3 · Once only.\n');
    expect((await store.card())?.lines.map((line) => line.id)).toEqual(['l-1', 'l-2']);
    clock.now = new Date('2026-11-26T09:00:00.000Z');
    const retried = await store.confirm(['l-1']);
    expect(retried.written.map((line) => line.id)).toEqual(['l-1']);
    expect(files.texts.get(PATHS.memory)).toBe('# Memory\n\n- 2026-11-25 · T-0042 · pia/qwen3 · Once only.\n');
    expect(retried.card?.lines.map((line) => line.id)).toEqual(['l-2']);
  });

  it('loses no line when proposals overlap', async () => {
    const { store } = setUp();
    await Promise.all(['a', 'b', 'c', 'd'].map((text) => store.propose(lineOf(text), '2026-11-25')));
    expect((await store.card())?.lines.map((line) => line.text).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('refuses an empty or over-long line and flattens a line break', async () => {
    const { store } = setUp();
    await expect(store.propose(lineOf('   '), '2026-11-25')).rejects.toThrow('one line');
    await expect(store.propose(lineOf('x'.repeat(301)), '2026-11-25')).rejects.toThrow('one line');
    expect((await store.propose(lineOf('two\nlines'), '2026-11-25')).lines[0]!.text).toBe('two lines');
  });

  it('keeps an existing memory.md heading and entries and caps the file, oldest out', async () => {
    const { store, files } = setUp();
    const old = Array.from({ length: MEMORY_LINES_MAX }, (_, n) => `- 2026-01-01 · you · lesson ${n}`);
    files.texts.set(PATHS.memory, ['# Memory', '', ...old, ''].join('\r\n'));
    await store.propose(lineOf('Newest.'), '2026-11-25');
    await store.confirm(['l-1']);
    const written = files.texts.get(PATHS.memory)!;
    expect(written.replace(/\r\n/g, '')).not.toContain('\n'); // req-556: the file's own line ends stay
    const rows = written.trimEnd().split('\r\n');
    expect(rows[0]).toBe('# Memory');
    expect(rows.filter((row) => row.startsWith('- '))).toHaveLength(MEMORY_LINES_MAX);
    expect(rows).not.toContain('- 2026-01-01 · you · lesson 0');
    expect(rows.at(-1)).toBe('- 2026-11-25 · — · pia/qwen3 · Newest.');
  });

  it('req-556: a line the owner pinned is the same line — the confirm writes nothing twice', async () => {
    const { store, files } = setUp();
    const pinned = '# Memory\n\n- 2026-11-20 · T-0042 · pia/qwen3 · Once only. [pinned]\n';
    files.texts.set(PATHS.memory, pinned);
    await store.propose(lineOf('Once only.', 'T-0042'), '2026-11-25');
    await store.confirm(['l-1']);
    expect(files.texts.get(PATHS.memory)).toBe(pinned);
  });

  it('req-556: appends after the section in place — prose between entries and the next section stay where they were', async () => {
    const { store, files } = setUp();
    const before = ['# Memory', '', '- 2026-11-20 · you · First.', 'A note the owner wrote.', '- 2026-11-21 · you · Second.', '', '## Elsewhere', 'other text', ''].join('\n');
    files.texts.set(PATHS.memory, before);
    await store.propose(lineOf('Newest.'), '2026-11-25');
    await store.confirm(['l-1']);
    expect(files.texts.get(PATHS.memory)).toBe(
      ['# Memory', '', '- 2026-11-20 · you · First.', 'A note the owner wrote.', '- 2026-11-21 · you · Second.', '- 2026-11-25 · — · pia/qwen3 · Newest.', '', '## Elsewhere', 'other text', ''].join('\n'),
    );
  });

  it('reads the memory and focus layers, null when a file is missing', async () => {
    const { store, files } = setUp();
    expect(await store.read('focus')).toBeNull();
    files.texts.set(PATHS.focus, 'The export by Friday.');
    files.texts.set(PATHS.memory, '# Memory\n');
    expect(await store.read('focus')).toBe('The export by Friday.');
    expect(await store.read('memory')).toBe('# Memory\n');
  });
});
