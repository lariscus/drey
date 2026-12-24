import { describe, expect, it } from 'vitest';
import { workingLine } from './working-line';

/** The catalog's words stand in as `key:minutes` (a plugin reads the catalog through `api.i18n`). */
const i18n = { t: (key: string, params?: Record<string, unknown>): string => `${key}:${String(params?.['minutes'])}` };
const NOW = Date.parse('2026-12-08T10:10:00Z');

describe('the working line of a streamed session (D-180, SDK 1.130)', () => {
  it("keeps the target's words while the session spoke within the last minute, and keeps a clock to change", () => {
    expect(workingLine(i18n, { working: 'Working…', workingSince: '2026-12-08T10:09:30Z' }, NOW)).toEqual({ text: 'Working…', ticking: true });
  });

  it('says how long a quiet session has been silent', () => {
    expect(workingLine(i18n, { working: 'Working…', workingSince: '2026-12-08T10:06:00Z' }, NOW)?.text).toBe('conversation.target.working_quiet:4');
    expect(workingLine(i18n, { working: 'Working…', workingSince: '2026-12-08T10:08:50Z' }, NOW)?.text).toBe('conversation.target.working_quiet:1');
  });

  it("without a stamp it is the target's words as they are (SDK 1.128); without words no line", () => {
    expect(workingLine(i18n, { working: 'Working…' }, NOW)).toEqual({ text: 'Working…', ticking: false });
    expect(workingLine(i18n, { workingSince: '2026-12-08T10:00:00Z' }, NOW)).toBeNull();
  });
});
