import { describe, expect, it } from 'vitest';
import { recordLine, SHELL_RECORD_ENV, shellRecorderFrom } from './shell-record';

const shell = { sessionId: 's', pid: 10, hostPid: 20, file: 'powershell.exe', requestedAt: 1, hostStartedAt: 1 };

describe('shell record (D-335)', () => {
  it('is off unless the e2e fixture names a file', () => {
    expect(shellRecorderFrom({})).toBeUndefined();
    expect(shellRecorderFrom({ [SHELL_RECORD_ENV]: '' })).toBeUndefined();
  });

  it('appends one JSON line per shell', () => {
    const writes: Array<[string, string]> = [];
    const record = shellRecorderFrom({ [SHELL_RECORD_ENV]: 'C:\\t\\r.jsonl' }, (file, text) => writes.push([file, text]));
    record?.(shell);
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe('C:\\t\\r.jsonl');
    expect(JSON.parse(writes[0][1])).toMatchObject({ pid: 10, hostPid: 20, file: 'powershell.exe' });
    expect(writes[0][1].endsWith('\n')).toBe(true);
  });

  it('skips a shell without a host pid and never throws on a failed write', () => {
    expect(recordLine({ ...shell, hostPid: undefined }, 1)).toBeNull();
    const record = shellRecorderFrom({ [SHELL_RECORD_ENV]: 'x' }, () => {
      throw new Error('disk full');
    });
    expect(() => record?.(shell)).not.toThrow();
  });
});
