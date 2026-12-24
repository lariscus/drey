import { describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import { i18n } from '../../../shared/i18n';
import { dayBreaks, dayLabel, localDayOf } from './transcript-days';

const now = new Date(2026, 10, 24, 10, 0);
const words = { t: i18n.t.bind(i18n), formatDayDate: i18n.formatDayDate.bind(i18n) };
const user = (key: string, at?: string): TranscriptEntry => ({ kind: 'user', key, text: key, ...(at !== undefined ? { at } : {}) });

describe('req-528: the day split', () => {
  it('reads the local day of a stamp, a bare date as that day', () => {
    expect(localDayOf('2026-11-24T23:59:00')).toBe('2026-11-24');
    expect(localDayOf('2026-11-24')).toBe('2026-11-24');
    expect(localDayOf('not a date')).toBeNull();
    expect(localDayOf(undefined)).toBeNull();
  });

  it('breaks at each new day; the first only when it is not today', () => {
    expect(dayBreaks([user('a', '2026-11-23T09:00:00'), user('b', '2026-11-23T10:00:00'), user('c', '2026-11-24T08:00:00')], now)).toEqual([
      '2026-11-23',
      null,
      '2026-11-24',
    ]);
    expect(dayBreaks([user('a', '2026-11-24T08:00:00'), user('b', '2026-11-24T09:00:00')], now)).toEqual([null, null]);
  });

  it('lets an entry without a stamp neither take a label nor break the day', () => {
    expect(dayBreaks([user('a', '2026-11-22T09:00:00'), user('b'), user('c', '2026-11-22T10:00:00')], now)).toEqual(['2026-11-22', null, null]);
  });

  it('takes a tool row its day from the tool', () => {
    const tool: TranscriptEntry = { kind: 'tool', key: 't', tool: { name: 'Read', state: 'done', at: '2026-11-20T09:00:00' } };
    expect(dayBreaks([tool], now)).toEqual(['2026-11-20']);
  });

  it('names the day: Today, Yesterday, else weekday and date', () => {
    expect(dayLabel(words, '2026-11-24', now)).toBe('Today');
    expect(dayLabel(words, '2026-11-23', now)).toBe('Yesterday');
    expect(dayLabel(words, '2026-11-17', now)).toBe('Tue, Nov 17');
    expect(dayLabel(words, '2025-12-30', now)).toBe('Tue, Dec 30, 2025');
  });
});
