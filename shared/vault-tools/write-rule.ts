import type { ScopedVault } from './scope';
import type { VaultWriteRule } from './types';
import type { WriteContext } from './write-context';

/**
 * How a change to this file is made: `live` puts it into the open tab at
 * once, unasked and unsaved (ADR-0049); a file the call carries in its
 * scope by itself (the attached note) is never refused — a rule of `off`
 * asks first instead, a diagram with its change record included (ADR-0124).
 */
export function ruleFor(ctx: WriteContext, vault: ScopedVault, path: string): VaultWriteRule | 'live' {
  const own = ctx.scope.file(vault.id, path);
  if (own?.live === true) {
    return 'live';
  }
  return own !== undefined && ctx.rule === 'off' ? 'confirm' : ctx.rule;
}
