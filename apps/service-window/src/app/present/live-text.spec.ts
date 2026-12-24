import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, createI18n, loadCatalog } from '../../../../../shared/i18n';
import type { SessionRun, StreamEvent } from '../../../../../shared/service-window/contract';
import { demoRuns } from '../api/demo-data';
import { sessionFacts } from './session-facts';
import { streamRows } from './stream-rows';

const i18n = createI18n({ locale: DEFAULT_LOCALE, catalog: loadCatalog(DEFAULT_LOCALE) });
const at = (s: number): string => `2026-12-08T10:00:${String(s).padStart(2, '0')}`;
const live: SessionRun = { ...demoRuns()[1]!, state: 'running' as const, turn: 'busy' as const, tokensIn: 0, tokensOut: 0, cacheReadTokens: 0 };

describe('the Stream view draws a thought and a reply as they arrive (D-180)', () => {
  const thinking: StreamEvent[] = [
    { ts: at(1), kind: 'text-delta', detail: 'thinking', text: 'The note asks ' },
    { ts: at(2), kind: 'text-delta', detail: 'thinking', text: 'for a column.' },
  ];

  it('the pieces grow one row', () => {
    expect(streamRows(i18n, thinking, null).map((row) => [row.kind, row.text, row.time])).toEqual([['system', 'thinking › The note asks for a column.', '10:00:01']]);
  });

  it('the whole thought and the whole reply take the place of their pieces', () => {
    const events: StreamEvent[] = [
      ...thinking,
      { ts: at(3), kind: 'note', text: 'thinking › The note asks for a column.' },
      { ts: at(4), kind: 'text-delta', text: 'I read ' },
      { ts: at(5), kind: 'text-delta', text: 'the schema.' },
      { ts: at(6), kind: 'text', text: 'I read the schema.' },
    ];
    expect(streamRows(i18n, events, null).map((row) => [row.kind, row.text])).toEqual([
      ['system', 'thinking › The note asks for a column.'],
      ['assistant', 'I read the schema.'],
    ]);
  });
});

describe('the Tokens fact during a turn (D-180)', () => {
  const tokens = (run: SessionRun): string | undefined => sessionFacts(i18n, run, [], Date.parse(at(30))).find((fact) => fact.label === 'Tokens')?.value;

  it('a harness that reports each call (Claude Code) shows its figures before the turn ends', () => {
    expect(tokens({ ...live, callTokens: { input: 42_000, cached: 40_000, output: 1_200 } })).toBe('42k in (40k cached) · 1.2k out');
  });

  it('one that reports at the turn end says so, with the context size it gave meanwhile', () => {
    expect(tokens({ ...live, callTokens: null, contextTokens: 41_200 })).toBe('not reported yet · context 41.2k');
    expect(tokens({ ...live, callTokens: null })).toBe('not reported yet');
  });

  it("an ended run that reported nothing stays 0, and the turn's totals win once they come", () => {
    expect(tokens({ ...live, state: 'done' })).toBe('0 in · 0 out');
    expect(tokens({ ...live, tokensIn: 50_000, tokensOut: 900, callTokens: { input: 1, cached: 0, output: 1 } })).toBe('50k in · 900 out');
  });
});

describe('service status messages', () => {
  it('formats the live run count', () => {
    expect(i18n.t('service_window.status.runs_live', { count: 4 })).toBe('4 sessions live');
    expect(i18n.t('service_window.status.runs_live', { count: 1 })).toBe('1 session live');
  });
});
