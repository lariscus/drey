import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseStatus } from '../shared/status';
import { GitRunner } from './git-runner';
import { stageCalls, stashPushCall } from './machine-state-args';

const TEMP = '.note.md.0a1b2c3d.tmp';

describe('machine state stays out of git (D-263)', () => {
  let top = '';
  let vault = '';
  let prefix = '';
  const git = new GitRunner(() => 'git');

  const write = (rel: string, text = 'x\n'): void => {
    fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
    fs.writeFileSync(path.join(vault, rel), text);
  };
  const stagedNames = async (): Promise<string[]> =>
    (await git.run(top, ['diff', '--cached', '--name-only'])).split(/\r?\n/).filter((l) => l !== '');
  const stage = async (paths: string[] = []): Promise<void> => {
    for (const call of stageCalls(paths)) {
      await git.run(vault, call.args, { pathspecMagic: call.pathspecMagic }, top);
    }
  };

  const setup = async (sub: string): Promise<void> => {
    top = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-drafts-'));
    vault = sub === '' ? top : path.join(top, sub);
    prefix = sub === '' ? '' : `${sub}/`;
    fs.mkdirSync(vault, { recursive: true });
    await git.run(top, ['init', '--quiet']);
    await git.run(top, ['config', 'core.autocrlf', 'false']);
    await git.run(top, ['config', 'user.name', 'Spec']);
    await git.run(top, ['config', 'user.email', 'spec@example.test']);
    fs.writeFileSync(path.join(vault, 'base.md'), 'base\n');
    await git.run(top, ['add', '-A']);
    await git.run(top, ['commit', '-q', '-m', 'base']);
  };

  afterEach(() => {
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  describe.each([
    ['a vault that is the repository', ''],
    ['a vault that is a subfolder of the repository', 'notes'],
  ])('%s', (_name, sub) => {
    beforeEach(async () => {
      await setup(sub);
      write('note.md', 'hello\n');
      write('topic/other.md');
      write('.drafts/assistant/scratch-abc.md', 'unsaved text\n');
      write('.drafts/unnamed-1.md');
      write(TEMP);
      write(`topic/${TEMP}`);
    });

    it('stage-all stages the notes and not the drafts or temp files', async () => {
      await stage();
      expect(await stagedNames()).toEqual([`${prefix}note.md`, `${prefix}topic/other.md`]);
    });

    it('staging a folder leaves the temp files in it out', async () => {
      await stage(['topic']);
      expect(await stagedNames()).toEqual([`${prefix}topic/other.md`]);
    });

    it('the changes list does not show untracked machine state', async () => {
      const out = await git.run(
        vault,
        ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all', '--', '.'],
        { readOnly: true },
        top,
      );
      const listed = parseStatus(out, prefix).unstaged.map((c) => c.path);
      expect(listed.sort()).toEqual(['note.md', 'topic/other.md']);
    });

    it('stash leaves the drafts on disk', async () => {
      const stash = stashPushCall('');
      await git.run(vault, stash.args, { pathspecMagic: stash.pathspecMagic }, top);
      expect(fs.existsSync(path.join(vault, '.drafts/assistant/scratch-abc.md'))).toBe(true);
      expect(fs.existsSync(path.join(vault, 'note.md'))).toBe(false);
    });
  });

  it('the cause: a plain add -A . stages the draft, whatever the exclude does', async () => {
    await setup('');
    write('.drafts/assistant/scratch-abc.md');
    await git.run(vault, ['add', '-A', '--', '.'], {}, top);
    expect(await stagedNames()).toEqual(['.drafts/assistant/scratch-abc.md']);
  });

  it('a user path stays literal: a file called [a].md is no pattern', async () => {
    await setup('');
    write('[a].md');
    write('a.md');
    await stage(['[a].md']);
    expect(await stagedNames()).toEqual(['[a].md']);
  });

  it('works when .drafts does not exist', async () => {
    await setup('');
    write('note.md');
    await stage();
    expect(await stagedNames()).toEqual(['note.md']);
  });

  it('a draft that is already tracked is not staged again by stage-all, but shows as modified', async () => {
    await setup('');
    write('note.md');
    write('.drafts/assistant/old.md', 'v1\n');
    await git.run(top, ['add', '-A']);
    await git.run(top, ['commit', '-q', '-m', 'old vault']);
    write('.drafts/assistant/old.md', 'v2\n');
    write('note.md', 'changed\n');
    await stage();
    expect(await stagedNames()).toEqual(['note.md']);
    const out = await git.run(vault, ['status', '--porcelain=v2', '-z', '--untracked-files=all'], { readOnly: true }, top);
    expect(parseStatus(out, '').unstaged.map((c) => c.path)).toEqual(['.drafts/assistant/old.md']);
    await stage(['.drafts/assistant/old.md']);
    expect(await stagedNames()).toEqual(['.drafts/assistant/old.md', 'note.md']);
  });
});
