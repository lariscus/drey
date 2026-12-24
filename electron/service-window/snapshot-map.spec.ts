import { describe, expect, it } from 'vitest';
import { componentsOf, failedPartsOf, sessionRunOf, partRunsOf, sessionsOf, streamEventsOf } from './snapshot-map';

/** The service's and its sessions' answers in the window's shapes (req-165/166). */
describe('snapshot mapping', () => {
  it('the components there are, and beside them the parts that did not start', () => {
    const status = { components: { index: { state: 'running', detail: '127.0.0.1:9', port: 9 }, sync: { state: 'gone mad' }, notes: { state: 'failed', detail: 'its file is damaged' } }, notStarted: ['notes'] };
    expect(componentsOf(status)).toEqual([
      { name: 'index', state: 'running', detail: '127.0.0.1:9' },
      { name: 'sync', state: 'stopped', detail: null },
    ]);
    expect(failedPartsOf(status)).toEqual([{ name: 'notes', reason: 'its file is damaged' }]);
    expect([componentsOf({}), failedPartsOf({})]).toEqual([[], []]);
  });

  it("the sessions: live ones and today's ended ones, newest first", () => {
    const now = new Date('2026-11-09T12:00:00');
    const infos = [
      { id: 'R-1', state: 'running', startedAt: '2026-11-09T08:00:00' },
      { id: 'R-2', state: 'done', startedAt: '2026-11-09T09:00:00', endedAt: new Date('2026-11-09T10:00:00').toISOString() },
      { id: 'R-3', state: 'done', startedAt: '2026-11-07T09:00:00', endedAt: '2026-11-07T10:00:00Z' },
    ];
    const runs = infos.map((info) => ({ part: 'sync', info }));
    expect(sessionsOf(runs, now).map((s) => s.id)).toEqual(['R-2', 'R-1']);
  });

  it('a session comes with the words of its part', () => {
    const words = { title: 'Index of notes', counted: true, tags: ['nightly'], facts: [{ label: 'Disk', value: 'C:' }, { label: 'Paid by', value: '' }], process: [{ label: 'Asked by', value: 'the clock' }] };
    expect(sessionRunOf('sync', { id: 'S-1', state: 'running', held: true, turn: 'busy', folder: 'W:/x', callTokens: { input: 3, cached: 1, output: 2 }, ...words })).toMatchObject({ ...words, held: true, turn: 'busy', folder: 'W:/x', callTokens: { input: 3, cached: 1, output: 2 } });
  });

  it('one of a part that says no words is still there, by its id', () => {
    expect(sessionRunOf('sync', { id: 'S-1', state: 'running', startedAt: 't', provider: 'p' })).toMatchObject({ part: 'sync', key: 'sync/S-1', id: 'S-1', title: 'S-1', lastActivity: 't', counted: false, tags: [], facts: [], process: [], callTokens: null, folder: '' });
  });

  it('what is no session is left out, and what is wrong in one is not taken', () => {
    const now = new Date();
    const bad = [null, 'x', {}, { id: 'a b', state: 'running' }, { id: 'S-1', state: 'running', title: { a: 1 }, startedAt: 5, tags: 'x', facts: [null, { label: 'L' }], callTokens: { input: 'x' }, folder: 7 }];
    const taken = sessionsOf(partRunsOf('sync', { runs: bad }), now);
    expect(taken).toMatchObject([{ id: 'S-1', title: 'S-1', startedAt: '', tags: [], facts: [], callTokens: { input: 0, cached: 0, output: 0 }, folder: '' }]);
    const long = { id: 'S-2', state: 'odd', endedAt: now.toISOString(), title: 'x'.repeat(9_000), tags: Array.from({ length: 99 }, () => 't') };
    expect(sessionsOf([{ part: 'sync', info: long }], now)).toMatchObject([{ state: 'failed', title: `${'x'.repeat(199)}…`, tags: { length: 20 } }]);
  });

  it('of more sessions than are drawn the live ones stay', () => {
    const ended = Array.from({ length: 600 }, (_, at) => ({ id: `e${at}`, state: 'done' }));
    const taken = partRunsOf('sync', { runs: [...ended, { id: 'live', state: 'running' }] });
    expect([taken.length, taken[0]!.info['id']]).toEqual([500, 'live']);
  });

  it("a stream file's lines, a cut first line skipped", () => {
    expect(streamEventsOf('"kind":"cut"}\n{"ts":"t","kind":"note","text":"x"}\n')).toEqual([{ ts: 't', kind: 'note', text: 'x' }]);
  });
});
