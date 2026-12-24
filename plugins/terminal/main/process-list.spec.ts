import { describe, expect, it } from 'vitest';
import { childrenOf, parseProcessList, processAlive } from './process-list';

const failing = (code: string | undefined) => (): void => {
  throw Object.assign(new Error('probe'), code === undefined ? {} : { code });
};

describe('processAlive (D-334)', () => {
  it('only "no such process" means gone', () => {
    expect(processAlive(42, failing('ESRCH'))).toBe(false);
  });

  it('access denied, an unforeseen error or one without a code counts as running', () => {
    expect(processAlive(42, failing('EPERM'))).toBe(true);
    expect(processAlive(42, failing('EINVAL'))).toBe(true);
    expect(processAlive(42, failing(undefined))).toBe(true);
  });

  it('a probe that succeeds is running; no pid at all is not', () => {
    expect(processAlive(42, () => undefined)).toBe(true);
    expect(processAlive(0, () => undefined)).toBe(false);
    expect(processAlive(-3, () => undefined)).toBe(false);
  });
});

describe('the process listing', () => {
  it('reads the listing\'s JSON and drops what is not a process', () => {
    const out = JSON.stringify([{ pid: 1, parentPid: 2, name: 'a.exe', createdAt: 3 }, { pid: 'x' }, null, { pid: 4, parentPid: 5, name: 'b.exe' }]);
    expect(parseProcessList(out)).toEqual([{ pid: 1, parentPid: 2, name: 'a.exe', createdAt: 3 }]);
    expect(parseProcessList('')).toEqual([]);
    expect(parseProcessList('not json')).toEqual([]);
    expect(parseProcessList('{"pid":1}')).toEqual([]);
  });

  it('lists nothing off Windows or without parents', async () => {
    expect(await childrenOf([1], 'linux')).toEqual([]);
    expect(await childrenOf([], 'win32')).toEqual([]);
  });
});
