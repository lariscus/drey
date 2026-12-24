import { describe, expect, it } from 'vitest';
import {
  MAX_COLS,
  MAX_WRITE_LENGTH,
  parseAck, parseClosing,
  parseResize,
  parseSession,
  parseSpawn,
  parseWrite,
  TerminalProtocolError,
} from './protocol';

describe('terminal protocol guards', () => {
  it('accepts a well-formed spawn and drops unknown fields', () => {
    const parsed = parseSpawn({ profileId: 'cmd', cwd: 'C:\\vault', cols: 80, rows: 24, file: 'evil.exe' });
    expect(parsed).toEqual({ profileId: 'cmd', cwd: 'C:\\vault', cols: 80, rows: 24 });
  });

  it.each([
    null,
    'cmd',
    [],
    { profileId: '', cwd: 'C:\\', cols: 80, rows: 24 },
    { profileId: 'cmd', cwd: 'C:\\', cols: 0, rows: 24 },
    { profileId: 'cmd', cwd: 'C:\\', cols: 80.5, rows: 24 },
    { profileId: 'cmd', cwd: 'C:\\', cols: MAX_COLS + 1, rows: 24 },
    { profileId: 'cmd', cwd: 42, cols: 80, rows: 24 },
  ])('refuses the spawn payload %j', (payload) => {
    expect(() => parseSpawn(payload)).toThrow(TerminalProtocolError);
  });

  it('allows an empty write but not an oversized one', () => {
    expect(parseWrite({ sessionId: 's', data: '' })).toEqual({ sessionId: 's', data: '' });
    expect(() => parseWrite({ sessionId: 's', data: 'x'.repeat(MAX_WRITE_LENGTH + 1) })).toThrow(TerminalProtocolError);
    expect(() => parseWrite({ sessionId: 's', data: 7 })).toThrow(TerminalProtocolError);
  });

  it('checks resize, ack and the session-only methods', () => {
    expect(parseResize({ sessionId: 's', cols: 120, rows: 40 })).toEqual({ sessionId: 's', cols: 120, rows: 40 });
    expect(() => parseResize({ sessionId: 's', cols: -1, rows: 40 })).toThrow(TerminalProtocolError);
    expect(parseAck({ sessionId: 's', bytes: 0 })).toEqual({ sessionId: 's', bytes: 0 });
    expect(() => parseAck({ sessionId: 's', bytes: -5 })).toThrow(TerminalProtocolError);
    expect(parseSession({ sessionId: 's' }, 'kill')).toEqual({ sessionId: 's' });
    expect(() => parseSession({}, 'busy')).toThrow(/terminal\.busy/);
  });

  it('takes the sessions about to close as a list of ids', () => {
    expect(parseClosing({ sessionIds: ['a', 'b'] })).toEqual({ sessionIds: ['a', 'b'] });
    for (const sessionIds of [undefined, 'a', [1], Array.from({ length: 201 }, () => 'a')]) {
      expect(() => parseClosing({ sessionIds })).toThrow(TerminalProtocolError);
    }
  });
});
