import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stdioStart } from './stdio-start';

describe('stdioStart on Windows', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-mcp-start-'));
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  it('names the program on PATH with its full path, and refuses one that is not there', () => {
    fs.writeFileSync(path.join(folder, 'tool.cmd'), '');
    const start = (command: string) => stdioStart({ kind: 'stdio', command, args: [], env: { TOKEN: 'x' } }, { PATH: folder, PATHEXT: '.exe;.cmd' }, true);
    expect(start('tool').command).toBe(path.join(folder, 'tool.cmd'));
    expect(start('tool').env).toMatchObject({ PATH: folder, TOKEN: 'x', NoDefaultCurrentDirectoryInExePath: 'drey' });
    expect(() => start('other')).toThrow('other was not found on PATH.');
  });
});
