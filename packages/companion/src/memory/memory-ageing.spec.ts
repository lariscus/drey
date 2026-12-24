import type { ProposedLine } from '../core/memory-store';
import { FakeCompanionFiles } from '../ports/companion-files.fake';
import { FileMemoryStore } from './file-memory-store';
import { ageingLines, AGEING_DAYS, daysBetween } from './memory-ageing';
import { entryOfRow, memoryEntriesOf, withoutEntries } from './memory-entries';
import { usedKeys } from './memory-use';

const PATHS = { memory: 'personas/pia/memory.md', focus: 'personas/pia/focus.md', state: 'personas/pia/companion-state.json' };

const MEMORY = [
  '# Memory',
  '',
  '- 2026-08-01 · — · pia/qwen3 · Reviews go to Ralf before Tessa.',
  '- 2026-08-02 · you · Fridays are for the backlog, not new tickets.',
  '- 2026-08-03 · T-0042 · pia/qwen3 · CSV exports keep their old columns. [pinned]',
  '- an undated lesson from before the line form',
  '- 2026-11-20 · — · pia/qwen3 · Tests run before a review starts.',
  '',
].join('\n');

function lineOf(text: string): ProposedLine {
  return { text, source: 'Conversation', ticket: null, model: 'qwen3' };
}

function setUp(now = '2026-11-25T09:00:00.000Z'): { files: FakeCompanionFiles; store: FileMemoryStore } {
  const files = new FakeCompanionFiles();
  files.texts.set(PATHS.memory, MEMORY);
  return { files, store: new FileMemoryStore({ files, paths: PATHS, now: () => new Date(now) }) };
}

describe('memory entries (req-542)', () => {
  it('reads the lesson, the date and the pin of every line form', () => {
    expect(memoryEntriesOf(MEMORY).map((entry) => [entry.lesson, entry.date, entry.pinned])).toEqual([
      ['Reviews go to Ralf before Tessa.', '2026-08-01', false],
      ['Fridays are for the backlog, not new tickets.', '2026-08-02', false],
      ['CSV exports keep their old columns.', '2026-08-03', true],
      ['an undated lesson from before the line form', null, false],
      ['Tests run before a review starts.', '2026-11-20', false],
    ]);
    expect(entryOfRow('2026-01-01 · T-0001 · loose prose').lesson).toBe('T-0001 · loose prose');
  });

  it('removes only the named rows, line ends and prose kept', () => {
    const text = MEMORY.replace(/\n/g, '\r\n');
    const after = withoutEntries(text, new Set(['reviews go to ralf before tessa']));
    expect(after).toBe(text.replace('- 2026-08-01 · — · pia/qwen3 · Reviews go to Ralf before Tessa.\r\n', ''));
  });
});

describe('memory use (req-542)', () => {
  const entries = memoryEntriesOf(MEMORY);

  it('counts a line used when the turn speaks of it, not when it only rode the prompt', () => {
    expect(usedKeys(entries, ['Should Ralf or Tessa do the review of T-12?'])).toEqual(['reviews go to ralf before tessa']);
    expect(usedKeys(entries, ['Wie wird das Wetter morgen?'])).toEqual([]);
  });

  it('needs two shared content words; grammar words do not count', () => {
    expect(usedKeys(entries, ['The tickets are there.'])).toEqual([]);
    expect(usedKeys(entries, ['No new tickets on Fridays, right?'])).toEqual(['fridays are for the backlog, not new tickets']);
  });
});

describe('memory ageing (req-542)', () => {
  it('ages a line unused for more than the span; pinned and undated lines never age', () => {
    const lines = ageingLines(memoryEntriesOf(MEMORY), [], '2026-11-25');
    expect(lines.map((line) => line.lesson)).toEqual(['Reviews go to Ralf before Tessa.', 'Fridays are for the backlog, not new tickets.']);
    expect(lines[0]).toMatchObject({ since: '2026-08-01', lastUse: null, unusedDays: daysBetween('2026-08-01', '2026-11-25'), source: null });
    expect(AGEING_DAYS).toBe(60);
  });

  it('a recent use keeps a line young; the span is the host’s', () => {
    const uses = [{ key: 'reviews go to ralf before tessa', source: 'T-0042', since: '2026-08-01', lastUse: '2026-11-01' }];
    expect(ageingLines(memoryEntriesOf(MEMORY), uses, '2026-11-25').map((line) => line.key)).toEqual(['fridays are for the backlog, not new tickets']);
    expect(ageingLines(memoryEntriesOf(MEMORY), uses, '2026-11-25', 20).map((line) => line.key)).toEqual([
      'fridays are for the backlog, not new tickets',
      'reviews go to ralf before tessa',
    ]);
  });
});

describe('FileMemoryStore — source, date and last use (req-542)', () => {
  it('a confirmed line carries its source and its date; it ages from there', async () => {
    const { store, files } = setUp('2026-09-01T09:00:00.000Z');
    files.texts.delete(PATHS.memory);
    await store.propose(lineOf('Answer first, then the reason.'), '2026-09-01');
    await store.confirm(['l-1']);
    expect(await store.ageing('2026-10-15')).toEqual([]);
    expect(await store.ageing('2026-11-25')).toEqual([
      { key: 'answer first, then the reason', lesson: 'Answer first, then the reason.', source: 'Conversation', since: '2026-09-01', lastUse: null, unusedDays: 85 },
    ]);
  });

  it('notes the lines a turn used, and only those; a used line stops ageing', async () => {
    const { store, files } = setUp();
    expect(await store.noteUse(['Ralf or Tessa for the review?', 'Ralf first, as you said.'], '2026-11-25')).toEqual(['reviews go to ralf before tessa']);
    expect((await store.ageing('2026-11-25')).map((line) => line.key)).toEqual(['fridays are for the backlog, not new tickets']);
    const writes = files.writes.get(PATHS.state);
    expect(await store.noteUse(['Nothing about memory here.'], '2026-11-25')).toEqual([]);
    expect(files.writes.get(PATHS.state)).toBe(writes);
  });

  it('keep resets the date and leaves memory.md alone; drop removes the row', async () => {
    const { store, files } = setUp();
    await store.keepAged(['fridays are for the backlog, not new tickets'], '2026-11-25');
    expect(files.texts.get(PATHS.memory)).toBe(MEMORY);
    expect((await store.ageing('2026-11-25')).map((line) => line.key)).toEqual(['reviews go to ralf before tessa']);
    await store.dropAged(['reviews go to ralf before tessa']);
    expect(files.texts.get(PATHS.memory)).toBe(MEMORY.replace('- 2026-08-01 · — · pia/qwen3 · Reviews go to Ralf before Tessa.\n', ''));
    expect(await store.ageing('2026-11-25')).toEqual([]);
    expect((await store.ageing('2026-11-25', 0)).map((line) => line.key)).toEqual(['tests run before a review starts']);
  });
});
