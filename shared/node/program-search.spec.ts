import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findOnPath, settledProgram } from './program-search';

describe('a program from the settings', () => {
  it('is a name or a full path; a relative one never counts from an opened folder', () => {
    expect(settledProgram('git')).toBe('git');
    expect(settledProgram(process.execPath)).toBe(process.execPath);
    expect(settledProgram('tools/git')).toBe(path.join(os.homedir(), 'tools', 'git'));
  });

  it('is looked for in the full paths of PATH only', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-path-'));
    try {
      fs.writeFileSync(path.join(folder, 'tool.cmd'), '');
      expect(findOnPath('tool', { Path: folder, PATHEXT: '.exe;.cmd' })).toBe(path.join(folder, 'tool.cmd'));
      expect(findOnPath('tool.cmd', { Path: folder })).toBe(path.join(folder, 'tool.cmd'));
      // The runner's own folder holds a package.json.
      expect(findOnPath('package.json', { Path: '.;' })).toBeNull();
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
