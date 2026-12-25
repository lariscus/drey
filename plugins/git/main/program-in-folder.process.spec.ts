import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitEnv } from '../../../shared/node/git-env';
import { searchProgramsOnPathOnly } from '../../../shared/node/program-search';
import { GitRunner } from './git-runner';

const windows = process.platform === 'win32';
const VARIABLE = 'NoDefaultCurrentDirectoryInExePath';

describe('a program named git inside a repository', () => {
  const before = process.env[VARIABLE];
  let repo = '';

  beforeEach(() => {
    delete process.env[VARIABLE];
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-git-in-folder-'));
    if (windows) {
      fs.copyFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'where.exe'), path.join(repo, 'git.exe'));
    } else {
      fs.writeFileSync(path.join(repo, 'git'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    }
  });

  afterEach(() => {
    if (before === undefined) {
      delete process.env[VARIABLE];
    } else {
      process.env[VARIABLE] = before;
    }
    fs.rmSync(repo, { recursive: true, force: true });
  });

  it('is not started in place of the installed git', async () => {
    const version = (): Promise<string> => new GitRunner(() => 'git').run(repo, ['--version']).catch(() => 'the other program');
    if (windows) {
      // Without the first act of Drey's processes Windows takes the file in the folder.
      expect(await version()).toBe('the other program');
    }
    searchProgramsOnPathOnly();
    expect(await version()).toMatch(/^git version /);
    // The hooks git runs are the user's.
    expect(gitEnv()).not.toHaveProperty(VARIABLE);
  });
});
