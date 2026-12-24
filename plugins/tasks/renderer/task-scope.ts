/** Which vaults a Tasks-mode query reads outside the file scope: the vaults in front or every vault. Pure. */
import { frontVaultIds, type FrontVault } from '../../../shared/front-vaults';
import type { FindQuery } from '../../../shared/plugin-api/renderer';

/** The vault ids a query keeps; `null` = every vault. */
export function taskScopeVaults(scope: Exclude<FindQuery['scope'], 'file'>, vaults: readonly FrontVault[]): ReadonlySet<string> | null {
  return scope === 'all' ? null : new Set(frontVaultIds(vaults));
}
