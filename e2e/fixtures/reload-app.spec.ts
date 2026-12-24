import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A desk spec reloads through `reloadApp` (`drey.ts`), which waits for start-up again: after a bare `page.reload()`
 * the restored session can still replace what the test opens next (2026-12-21, `fidelity-workspace-settings`).
 * Mission Control specs reload a browser page of their own app and are left out.
 */
const E2E = path.resolve(__dirname, '..');

function specFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? specFiles(full) : entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('reloads in the desk specs', () => {
  it('go through reloadApp, never a bare page.reload()', () => {
    const bare = specFiles(E2E)
      .filter((file) => !path.basename(file).startsWith('mission-control') && path.basename(file) !== 'start-up.ts' && file !== __filename)
      .filter((file) => /\bpage\.reload\(/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(E2E, file));
    expect(bare).toEqual([]);
  });
});
