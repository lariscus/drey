import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => electronMock.userData }, dialog: {}, shell: {}, BrowserWindow: { getAllWindows: () => [] } }));

import { vaultAccessOf } from '../../shared/vault-tools';
import { atomicWriteFile } from '../safe-file';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from '../workspace';
import { createSkills } from './create-skills';
import { SkillStore } from './skill-store';
import { DIR, skillText } from './skills.spec-support';

/** A skill's folder may be a link on the disk: the rule of the place it leads to decides, not that of the link. */
let given = '';
const at = (...parts: string[]): string => path.join(given, ...parts);
const put = (folder: string, name: string): void => {
  fs.mkdirSync(at(folder), { recursive: true });
  fs.writeFileSync(at(folder, 'SKILL.md'), skillText(name, `Line of ${name}`));
};
beforeEach(() => {
  given = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'drey-skill-links-'));
  electronMock.userData = at('userData');
  fs.mkdirSync(at('userData'));
  put(`work/${DIR}/open`, 'Open');
  put('work/Diary', 'Diary');
  put('elsewhere', 'Outside');
  fs.symlinkSync(at('work/Diary'), at(`work/${DIR}/diary`), 'junction');
  fs.symlinkSync(at('elsewhere'), at(`work/${DIR}/outside`), 'junction');
});
afterEach(() => fs.rmSync(given, { recursive: true, force: true }));

it('gives nothing of a private folder behind a link, and nothing that lies outside the vault', async () => {
  const vaults = new VaultManager();
  const manager = new WorkspaceManager(vaults, at('userData/workspace-config.json'));
  const created = await manager.create({ name: 'Work', mainFolder: at('work'), existingFolder: true, folders: [], readOnlyFolders: [] });
  if (!created.ok) {
    throw new Error(created.error);
  }
  manager.update(created.id, { piaChange: { op: 'set', list: 'folders', key: 'main/Diary', state: 'local' } });
  const { shelf, reader } = createSkills({
    vault: vaults,
    readPoint: { access: (flag: boolean) => vaultAccessOf(vaults.listWorkspaces(), flag), readsPrivate: () => false } as never,
    vaults: () => vaults.listVaults(),
    promptsDirOf: () => DIR,
    store: new SkillStore({ root: at('userData/skills'), replace: atomicWriteFile }),
    changed: () => undefined,
    log: () => undefined,
  });
  const vaultId = vaults.getActiveVaultId()!;
  for (const name of ['Open', 'Diary', 'Outside']) {
    await shelf.press({ vaultId, path: `${DIR}/${name.toLowerCase()}/SKILL.md` }, { text: skillText(name, `Line of ${name}`), files: [] });
  }
  expect(await reader.offered({ mayReadPrivate: false })).toEqual(['- Open: Line of Open']);
  expect((await reader.offered({ mayReadPrivate: true })).join()).not.toContain('Outside');
  expect(await reader.pick({ vaultId, path: `${DIR}/diary/SKILL.md` }, { mayReadPrivate: false, draft: true })).toBeNull();
});
