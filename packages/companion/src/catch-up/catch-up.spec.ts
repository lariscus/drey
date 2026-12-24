import { FakeCompanionFiles } from '../ports/companion-files.fake';
import { FileMemoryStore } from '../memory/file-memory-store';
import { CatchUp, type FactWording } from './catch-up';
import type { CompanionRecord } from './companion-record';

const PATHS = { memory: 'm.md', focus: 'f.md', state: 's.json' };

/** The host's wording stands in for the catalog; `question` and `handed-to-owner` are not journal facts here. */
const WORDING: FactWording = {
  sentence(record) {
    if (record.kind === 'done') return `${record.ticket} is done.`;
    if (record.kind === 'answered') return `The question on ${record.ticket} is answered.`;
    return null;
  },
};

function recordOf(id: string, at: string, kind: CompanionRecord['kind'], ticket = 'T-0042'): CompanionRecord {
  return { id, at, kind, ticket, title: 'CSV export', name: kind === 'answered' ? 'ben' : null, target: `ticket:${ticket}` };
}

function setUp(): { store: FileMemoryStore; catchUp: CatchUp; files: FakeCompanionFiles } {
  const files = new FakeCompanionFiles();
  const store = new FileMemoryStore({ files, paths: PATHS, now: () => new Date('2026-11-26T07:00:00.000Z') });
  return { files, store, catchUp: new CatchUp(store, WORDING, store) };
}

/** While Drey was closed, a ticket reached Done and a worker's question was answered on the phone. */
const NIGHT: readonly CompanionRecord[] = [
  recordOf('e-11', '2026-11-25T23:10:00.000Z', 'answered', 'T-0043'),
  recordOf('e-12', '2026-11-26T01:40:00.000Z', 'done'),
];

describe('CatchUp — the catch-up at start', () => {
  it('turns the records since the last turn into one fact each, with its source, and a recap of both', async () => {
    const { catchUp } = setUp();
    const result = await catchUp.run(NIGHT, '2026-11-26');
    expect(result.added.map((fact) => [fact.key, fact.day, fact.sentence, fact.source])).toEqual([
      ['e-11', '2026-11-26', 'The question on T-0043 is answered.', { label: 'T-0043', target: 'ticket:T-0043' }],
      ['e-12', '2026-11-26', 'T-0042 is done.', { label: 'T-0042', target: 'ticket:T-0042' }],
    ]);
    expect(result.recap?.facts).toEqual(result.added);
  });

  it('a second start adds nothing twice and opens with no recap', async () => {
    const { catchUp, store } = setUp();
    await catchUp.run(NIGHT, '2026-11-26');
    const again = await catchUp.run(NIGHT, '2026-11-26');
    expect(again).toEqual({ added: [], recap: null });
    expect((await store.journalFacts(null)).map((fact) => fact.key)).toEqual(['e-11', 'e-12']);
  });

  it('takes only what is newer than the stamp, and a record at the stamp is not taken again', async () => {
    const { catchUp } = setUp();
    await catchUp.run(NIGHT, '2026-11-26');
    const later = [...NIGHT, recordOf('e-13', '2026-11-26T08:00:00.000Z', 'done', 'T-0044')];
    const result = await catchUp.run(later, '2026-11-26');
    expect(result.added.map((fact) => fact.key)).toEqual(['e-13']);
  });

  it('moves the stamp past records that are no journal fact, so they are not looked at again', async () => {
    const { catchUp, store } = setUp();
    const result = await catchUp.run([recordOf('e-20', '2026-11-26T02:00:00.000Z', 'question')], '2026-11-26');
    expect(result).toEqual({ added: [], recap: null });
    expect(await store.stamp()).toBe('2026-11-26T02:00:00.000Z');
  });

  it('attaches the standing card to the recap when it is open', async () => {
    const { catchUp, store } = setUp();
    const card = await store.propose({ text: 'Short answers first.', source: 'conversation', ticket: null, model: 'qwen3' }, '2026-11-25');
    const result = await catchUp.run(NIGHT, '2026-11-26');
    expect(result.recap?.card).toEqual(card);
  });

  it('keeps facts pending until the host has written them into the daily note', async () => {
    const { catchUp, store } = setUp();
    await catchUp.run(NIGHT, '2026-11-26');
    expect((await store.pendingFacts()).map((fact) => fact.key)).toEqual(['e-11', 'e-12']);
    await store.markWritten(['e-11']);
    expect((await store.pendingFacts()).map((fact) => fact.key)).toEqual(['e-12']);
    expect((await store.journalFacts('2026-11-26T00:00:00.000Z')).map((fact) => fact.key)).toEqual(['e-12']);
  });

  it('a duplicate record id inside one batch becomes one fact', async () => {
    const { catchUp } = setUp();
    const result = await catchUp.run([NIGHT[1]!, NIGHT[1]!], '2026-11-26');
    expect(result.added).toHaveLength(1);
  });
});
