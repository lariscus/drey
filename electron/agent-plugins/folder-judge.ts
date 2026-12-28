import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { MANIFEST_FILE } from '../../shared/agent-plugins';
import { isPathInside } from '../path-guard';
import { judgeRead, type JudgeReadDeps } from '../plugin-host';
import type { AgentPluginsDeps } from './agent-plugins';

const realOf = (folder: string): Promise<string> => fsp.realpath(folder).catch(() => path.resolve(folder));

/** The read point's verdict on a package's folder, by the vault it lies in. The agreed copy counts, so the folder itself may be gone. */
export function folderJudge(deps: JudgeReadDeps): AgentPluginsDeps['judge'] {
  return async (folder, { mayReadPrivate }) => {
    // The innermost one, where vaults lie in each other.
    const real = await realOf(folder);
    const vaults = await Promise.all(deps.vaultManager.listAllVaults().map(async ({ id, path: at }) => ({ id, path: await realOf(at) })));
    const vault = vaults
      .filter((one) => isPathInside(one.path, real))
      .sort((a, b) => b.path.length - a.path.length)[0];
    if (vault === undefined) {
      return { closed: null, private: false };
    }
    const at = path.relative(vault.path, path.join(real, MANIFEST_FILE)).replaceAll('\\', '/');
    return judgeRead(deps, at, { vaultId: vault.id, mayReadPrivate, of: 'name' });
  };
}
