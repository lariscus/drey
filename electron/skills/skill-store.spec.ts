import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { atomicWriteFile } from '../safe-file';
import { SkillStore } from './skill-store';

it('a rename asked for while a press is being kept takes that version along', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-skill-store-'));
  try {
    const store = new SkillStore({ root, replace: atomicWriteFile });
    const [from, to] = ['a/SKILL.md', 'b/SKILL.md'].map((file) => ({ vaultId: 'work', path: file })) as [{ vaultId: string; path: string }, { vaultId: string; path: string }];
    await Promise.all([store.press(from, { text: 'Text', files: [] }, 1), store.rename({ ...from, path: 'a' }, { ...to, path: 'b' })]);
    expect(await store.records('work')).toMatchObject([{ path: to.path, version: { text: 'Text' } }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
