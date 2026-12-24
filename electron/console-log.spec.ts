import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConsoleLog } from './console-log';

describe("main's service log (D-181)", () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes warnings and errors to drey.log as well, info to the console only', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lines: string[] = [];
    const log = createConsoleLog((line) => lines.push(line));
    log('plugin "terminal" activated');
    log('plugin "terminal": terminal: could not start a shell (folder_missing): The start folder does not exist', 'warn');
    log('plugin "x": boom', 'error');
    expect(lines).toEqual([
      '[main/warn] plugin "terminal": terminal: could not start a shell (folder_missing): The start folder does not exist',
      '[main/error] plugin "x": boom',
    ]);
    expect(console.log).toHaveBeenCalledWith('plugin "terminal" activated');
  });
});
