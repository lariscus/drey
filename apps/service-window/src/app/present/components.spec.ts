import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, createI18n, loadCatalog } from '../../../../../shared/i18n';
import { demoLog, demoSnapshot } from '../api/demo-data';
import { componentRows } from './component-rows';
import { clock, compact, joinParts, shortRef } from './format';
import { appendLog, logRows, LOG_LIMIT } from './log-rows';
import { statusLine } from './status-line';

const i18n = createI18n({ locale: DEFAULT_LOCALE, catalog: loadCatalog(DEFAULT_LOCALE) });

describe('format', () => {
  it('joins present parts with the dot', () => {
    expect(joinParts(['a', null, '', 'b', undefined, false])).toBe('a · b');
  });
  it('formats clock, compact numbers and refs', () => {
    expect(clock('2026-11-09T08:12:03', true)).toBe('08:12:03');
    expect(clock('2026-11-09T08:12:03')).toBe('08:12');
    expect(clock('nope')).toBe('');
    expect(compact(i18n, 112_000)).toBe('112k');
    expect(compact(i18n, 4_100)).toBe('4.1k');
    expect(shortRef('e4b9a7d3c02e71c0')).toBe('e4b9…71c0');
    expect(shortRef('abc')).toBe('abc');
  });
});

describe('statusLine', () => {
  it('reads the board 8a line', () => {
    const line = statusLine(i18n, demoSnapshot());
    expect(line.running).toBe(true);
    expect(line.text).toBe('Running since 08:12 · pid 18240 · 4 components · 2 sessions live');
  });
  it('reads stopped for a null snapshot or a stopped service', () => {
    expect(statusLine(i18n, null)).toEqual({ running: false, text: 'Service not running' });
    expect(statusLine(i18n, { ...demoSnapshot(), running: false }).running).toBe(false);
  });
});

describe('componentRows', () => {
  const rows = componentRows(i18n, demoSnapshot());

  it('draws each component in the words of its part, its dot by the state, and the local model last', () => {
    expect(rows.map((row) => [row.name, row.detail, row.dot])).toEqual([
      ['Index', '127.0.0.1:52114 · folder Notes', 'running'],
      ['Summaries', '2 sessions live', 'running'],
      ['Reader', '', 'running'],
      ['Mail', 'off', 'off'],
      ['Local model (LM Studio)', 'not reachable · last seen 07:40', 'failed'],
    ]);
  });

  it('gives a component the buttons its part names, in their order', () => {
    expect(rows.map((row) => row.buttons.map((button) => button.action))).toEqual([['restart'], ['restart', 'stop'], [], ['start'], []]);
    expect(rows[1]?.buttons[0]?.label).toBe('Restart Summaries');
    expect(rows.map((row) => row.component)).toEqual(['index', 'summaries', 'reader', 'mail', null]);
  });

  it('a component that starts is amber, one that failed red', () => {
    const [index] = demoSnapshot().components;
    const dots = (['starting', 'failed', 'sleeping', 'external'] as const).map((state) => componentRows(i18n, { ...demoSnapshot(), components: [{ ...index!, state }] })[0]?.dot);
    expect(dots).toEqual(['warn', 'failed', 'off', 'off']);
  });

  it('says nothing of a local model nobody has asked yet', () => {
    const row = componentRows(i18n, { ...demoSnapshot(), model: { reachable: null, name: null, lastSeen: null } }).at(-1);
    expect(row).toMatchObject({ name: 'Local model', detail: '', dot: 'off' });
  });

  it('a part that did not start has a row before the others, with its reason and no buttons', () => {
    const only = componentRows(i18n, { ...demoSnapshot(), components: [], failedParts: [{ name: 'notes', reason: 'its file is damaged' }] });
    expect(only.map((row) => row.id)).toEqual(['part:notes', 'model']);
    expect(only[0]).toMatchObject({ name: 'The part “notes” did not start', detail: 'its file is damaged', dot: 'failed', buttons: [] });
  });

  it('has no rows without a snapshot', () => {
    expect(componentRows(i18n, null)).toEqual([]);
  });
});

describe('log rows', () => {
  const lines = demoLog();
  it('filters by level and component', () => {
    expect(logRows(lines, 'all', 'all')).toHaveLength(9);
    expect(logRows(lines, 'warn', 'all').map((row) => row.level)).toEqual(['warn', 'error']);
    expect(logRows(lines, 'error', 'all')).toHaveLength(1);
    expect(logRows(lines, 'all', 'index')).toHaveLength(1);
    expect(logRows(lines, 'all', 'all')[0]?.time).toBe('08:12:03');
  });
  it('keeps the last 2000 lines', () => {
    const many = Array.from({ length: LOG_LIMIT + 5 }, (_, index) => ({ ...lines[0]!, message: String(index) }));
    const kept = appendLog([], many);
    expect(kept).toHaveLength(LOG_LIMIT);
    expect(kept[0]?.message).toBe('5');
  });
});
