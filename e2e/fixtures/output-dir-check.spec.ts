import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { heldEntries, heldMessage } from './output-dir-check';
import { isRunnerTestCommand } from './preflight';

describe('heldEntries (D-335)', () => {
  it('moves each entry and back, so a free folder is left as it was', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'held-spec-'));
    try {
      fs.mkdirSync(path.join(dir, 'some-test', 'vault'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'e2e-report.json'), '{}');
      expect(heldEntries(dir)).toEqual([]);
      expect(fs.readdirSync(dir).sort()).toEqual(['e2e-report.json', 'some-test']);
      expect(fs.existsSync(path.join(dir, 'some-test', 'vault'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('names an entry that cannot be moved, with its error code', () => {
    const moved: string[] = [];
    const held = heldEntries('C:\\r\\test-results', {
      list: () => ['free', 'terminal-folding-vault'],
      rename: (from, to) => {
        if (from.includes('terminal-folding')) {
          throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
        }
        moved.push(`${path.basename(from)} -> ${path.basename(to)}`);
      },
    });
    expect(held).toEqual(['terminal-folding-vault (EPERM)']);
    expect(moved).toHaveLength(2);
    expect(heldMessage('test-results', held)).toContain('terminal-folding-vault (EPERM)');
  });

  it('is empty for a folder that does not exist', () => {
    expect(heldEntries(path.join(os.tmpdir(), `held-spec-missing-${process.pid}`))).toEqual([]);
  });
});

describe('isRunnerTestCommand', () => {
  it('is the runner of a real run only', () => {
    expect(isRunnerTestCommand(['node', 'cli.js', 'test', 'e2e/terminal.spec.ts'])).toBe(true);
    expect(isRunnerTestCommand(['node', 'cli.js', 'test', '--list', '--reporter=json'])).toBe(false);
    // a worker: forked with no arguments
    expect(isRunnerTestCommand(['node', 'workerProcessEntry.js'])).toBe(false);
    expect(isRunnerTestCommand(['node', 'cli.js', 'show-report'])).toBe(false);
  });
});
