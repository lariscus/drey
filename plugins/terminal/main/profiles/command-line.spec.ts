import { describe, expect, it } from 'vitest';
import { expandEnv, parseCommandLine, resolveExecutable, splitCommandLine } from './command-line';

const ENV = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Tools;C:\\Windows\\System32', PATHEXT: '.COM;.EXE;.BAT' };

describe('command lines the Windows Terminal way (req-601c)', () => {
  it('expands %NAME% case-insensitively and leaves unknown names', () => {
    expect(expandEnv('%systemroot%\\System32\\cmd.exe %NOPE%', ENV)).toBe('C:\\Windows\\System32\\cmd.exe %NOPE%');
  });

  it('splits on spaces outside quotes, keeps empty quoted words and escaped quotes', () => {
    expect(splitCommandLine('"C:\\Program Files\\Git\\bin\\bash.exe" -i -l')).toEqual(['C:\\Program Files\\Git\\bin\\bash.exe', '-i', '-l']);
    expect(splitCommandLine('cmd /k "" say \\"hi\\"')).toEqual(['cmd', '/k', '', 'say', '"hi"']);
  });

  it('resolves a bare name on PATH with PATHEXT, a path with an extension as it is', () => {
    const files = new Set(['C:\\Windows\\System32\\wsl.exe', 'D:\\node\\node.exe']);
    const exists = (file: string): boolean => files.has(file);
    expect(resolveExecutable('wsl', ENV, exists)).toBe('C:\\Windows\\System32\\wsl.exe');
    expect(resolveExecutable('D:\\node\\node.exe', ENV, exists)).toBe('D:\\node\\node.exe');
    expect(resolveExecutable('missing', ENV, exists)).toBeNull();
  });

  it('parses a stored command line into the program and its arguments, null when the program is gone', () => {
    const exists = (file: string): boolean => file === 'C:\\Windows\\System32\\cmd.exe';
    expect(parseCommandLine('%SystemRoot%\\System32\\cmd.exe /k echo', ENV, exists)).toEqual({
      file: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/k', 'echo'],
    });
    expect(parseCommandLine('gone.exe', ENV, exists)).toBeNull();
    expect(parseCommandLine('  ', ENV, exists)).toBeNull();
  });
});
