import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, createI18n, loadCatalog } from '../../../../../shared/i18n';
import type { StreamEvent } from '../../../../../shared/service-window/contract';
import { demoRuns, demoStream } from '../api/demo-data';
import { idLine, processRows, sessionFacts } from './session-facts';
import { sessionList } from './session-list';
import { mcpStats, rawRows, streamRows, toolRows } from './stream-rows';

const i18n = createI18n({ locale: DEFAULT_LOCALE, catalog: loadCatalog(DEFAULT_LOCALE) });
const runs = demoRuns();
const busy = runs[1]!;
const AT_NIGHT = { summaries: { counted: '{count} at night', note: null } };

describe('sessionList', () => {
  const list = sessionList(i18n, runs, Date.now(), AT_NIGHT);

  it('summarises the sessions, those the part counts apart, and the held ones', () => {
    expect(list.summary).toBe('2 sessions · 2 at night · 0 held');
    expect(sessionList(i18n, [{ ...busy, counted: false }], Date.now(), AT_NIGHT).summary).toBe('1 session · 0 at night · 0 held');
    expect(sessionList(i18n, runs, Date.now(), {}).summary).toBe('2 sessions · 0 held');
    expect(list.endedCount).toBe(7);
  });

  it('each part counts its own sessions in its own words', () => {
    const mail = { ...busy, part: 'mail', key: `mail/${busy.id}` };
    const words = { ...AT_NIGHT, mail: { counted: '{count} letters', note: null }, clock: { counted: null, note: 'Kept.' } };
    const both = sessionList(i18n, [busy, mail, { ...mail, key: 'mail/2', counted: false }], Date.now(), words);
    expect(both.summary).toBe('3 sessions · 1 at night · 1 letters · 0 held');
    expect(new Set(both.live.map(({ key }) => key)).size).toBe(3);
  });
  it('titles and details the live rows', () => {
    expect(list.live.map((row) => row.title)).toEqual(['Week 45 · check', 'Week 44 · summary']);
    expect(list.live[0]?.detail).toBe('opencode · qwen3-coder · turn 6 · 9 min quiet');
    expect(list.live[1]?.detail).toBe('claude-code · sonnet · turn 3 · writing');
    expect(list.live.map((row) => row.dot)).toEqual(['running', 'running']);
    expect(list.live[1]?.buttonLabel).toBe('Stop Week 44 · summary');
  });
  it('marks failed ended runs red', () => {
    expect(list.ended.some((row) => row.dot === 'failed')).toBe(true);
  });
  it('draws a held run as held, with the release button', () => {
    const held = sessionList(i18n, [{ ...busy, held: true, turn: 'idle' as const }], Date.now(), AT_NIGHT);
    expect(held.summary).toBe('1 session · 1 at night · 1 held');
    expect(held.live[0]).toMatchObject({ dot: 'held', buttonLabel: 'Release Week 44 · summary' });
    expect(held.live[0]?.detail).toBe('claude-code · sonnet · turn 3 · held');
  });
  it('says queued while a session has no worker yet', () => {
    const queued = { ...busy, state: 'starting' as const };
    expect(sessionList(i18n, [queued], Date.now(), {}).live[0]?.detail).toBe('claude-code · sonnet · turn 3 · queued');
  });
  it('names the worktree in the process rows', () => {
    expect(processRows(i18n, busy).find((row) => row.label === 'Worktree')?.value).toBe(busy.folder);
  });
});

describe('sessionFacts', () => {
  const events = demoStream();
  const facts = sessionFacts(i18n, busy, events);
  const byLabel = (label: string) => facts.find((fact) => fact.label === label);

  it('reads the fact grid', () => {
    expect(byLabel('Tool · model')?.value).toBe('claude-code · sonnet');
    expect(byLabel('Session ref')).toMatchObject({ mono: 'e4b9…71c0', value: 'resumable' });
    expect(byLabel('Tokens')?.value).toBe('112k in (98k cached) · 4.1k out');
    expect(byLabel('MCP')?.value).toBe('drey · 2 calls, 1 refused');
    expect(facts.at(-1)).toEqual({ label: 'Paid by', mono: null, value: 'Model A' });
  });
  it('omits what is missing', () => {
    const bare = sessionFacts(i18n, { ...busy, model: null, sessionRef: null, facts: [], cacheReadTokens: 0 }, []);
    expect(bare[0]?.value).toBe('claude-code');
    expect(bare[1]).toMatchObject({ mono: null, value: '' });
    expect(bare[2]?.value).toBe('112k in · 4.1k out');
    expect(bare[4]?.value).toBe('');
  });
  it('D-177: says what a live worker does, from its last event — a silent busy turn says since when', () => {
    const at = new Date(2026, 11, 8, 0, 43, 7);
    const silent = { ...busy, turn: 'busy' as const, held: false, lastActivity: at.toISOString() };
    const activity = (run: typeof busy, nowMs: number) => sessionFacts(i18n, run, [], nowMs).find((fact) => fact.label === 'Activity')?.value;
    expect(activity(silent, at.getTime() + 30_000)).toBe('writing · last output 00:43');
    expect(activity(silent, at.getTime() + 4 * 60_000)).toBe('writing · no output since 00:43, 4 min');
    expect(activity({ ...silent, turn: 'idle' as const }, at.getTime() + 4 * 60_000)).toBe('waiting since 00:43');
    expect(activity({ ...silent, state: 'done' as const }, at.getTime())).toBe('');
    expect(sessionList(i18n, [silent], at.getTime() + 4 * 60_000, {}).live[0]?.detail).toBe('claude-code · sonnet · turn 3 · writing · no output for 4 min');
    expect(sessionList(i18n, [silent], at.getTime() + 59_000, {}).live[0]?.detail).toBe('claude-code · sonnet · turn 3 · writing');
  });
  it('builds the id line', () => {
    expect(idLine(i18n, busy)).toBe('S-20261101T1000-nut1 · pid 19877 · asked by you');
  });
  it('lists the process facts', () => {
    const rows = processRows(i18n, busy);
    expect(rows.map((row) => row.label)).toEqual(['pid', 'State', 'Tool', 'Started', 'Ended', 'Worktree', 'Session ref', 'Asked by']);
    expect(rows[0]?.value).toBe('19877');
  });
});

describe('stream rows', () => {
  const events = demoStream();
  it('maps the board 8b stream', () => {
    const rows = streamRows(i18n, events, busy);
    expect(rows.map((row) => row.kind)).toEqual([
      'system', 'user', 'assistant', 'tool', 'tool', 'tool', 'tool', 'tool', 'assistant', 'usage',
    ]);
    expect(rows[1]?.text).toBe('[instruction, 9.8k tokens, open under Instruction]');
    expect(rows[5]?.tone).toBe('error');
    expect(rows[9]?.text).toBe('turn 3 · input 41k (38k cached) · output 1.4k');
    expect(rows[0]?.time).toBe('08:33:09');
  });
  it('skips running tools, partial deltas and plain usage events', () => {
    const more: StreamEvent[] = [
      { ts: '2026-11-09T09:00:00', kind: 'tool', tool: 'Read', detail: 'running', text: 'Read x' },
      { ts: '2026-11-09T09:00:01', kind: 'text-delta', detail: 'start', text: 'par' },
      { ts: '2026-11-09T09:00:02', kind: 'text-delta', detail: 'end', text: 'whole' },
      { ts: '2026-11-09T09:00:03', kind: 'usage', tokensIn: 5 },
      { ts: '2026-11-09T09:00:04', kind: 'error', text: 'boom' },
      { ts: '2026-11-09T09:00:05', kind: 'result', text: 'done' },
    ];
    const rows = streamRows(i18n, more, null);
    expect(rows.map((row) => [row.kind, row.text])).toEqual([
      ['assistant', 'whole'],
      ['error', 'boom'],
      ['result', 'done'],
    ]);
    expect(rows[1]?.tone).toBe('error');
  });
  it('keeps only tool rows for Tool calls and one-line JSON for Raw', () => {
    expect(toolRows(i18n, events, busy)).toHaveLength(5);
    expect(rawRows(events)).toHaveLength(10);
    expect(JSON.parse(rawRows(events)[2]!)).toMatchObject({ kind: 'text' });
  });
  it('counts MCP calls, refusals and servers', () => {
    expect(mcpStats(demoStream())).toEqual({ calls: 2, refused: 1, servers: ['drey'] });
  });
});
