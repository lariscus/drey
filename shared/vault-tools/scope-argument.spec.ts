import { describe, expect, it } from 'vitest';
import { ToolScope, type ScopedVault } from './scope';
import type { ToolVault } from './types';

/**
 * D-197: a tool's `vault` argument names a vault by its id or by its name. Pia's `vault_read` with
 * `vault: "Nutty Maps"` was refused as *not available* on 2026-12-10, although the refusal
 * printed that very name beside the id — a model names a vault by its name.
 */
const CHESTNUT = { id: 'v057f405ba3', name: 'Nutty Maps', exists: true };
const SPECS = { id: 'v17447e4d7f', name: 'specs', exists: true };

const registry = (...entries: readonly { id: string; name: string; exists: boolean }[]): ToolVault =>
  ({ listVaults: () => [...entries], getActiveVaultId: () => entries[0]?.id ?? null }) as unknown as ToolVault;

describe('the vault an argument names (D-197)', () => {
  it('is found by its name as the registry lists it, as it always was by its id', () => {
    const scope = new ToolScope(registry(CHESTNUT, SPECS), { scope: [CHESTNUT.id, SPECS.id] });
    const chestnut: ScopedVault = { id: CHESTNUT.id, name: CHESTNUT.name };
    const specs: ScopedVault = { id: SPECS.id, name: SPECS.name };
    expect(scope.one('Nutty Maps')).toEqual(chestnut);
    expect(scope.one(SPECS.name)).toEqual(specs);
    expect(scope.one(CHESTNUT.id)).toEqual(chestnut);
    expect(scope.many('specs')).toEqual({ vaults: [specs], labelled: true });
    expect(scope.many(SPECS.id)).toEqual({ vaults: [specs], labelled: true });
    expect(scope.locate('concepts/chestnut.md', 'Nutty Maps')).toEqual({ vault: chestnut, path: 'concepts/chestnut.md' });
  });

  it('a name in another case, or one that is not there, is refused with the id and the name to pass', () => {
    const scope = new ToolScope(registry(CHESTNUT, SPECS), { scope: [CHESTNUT.id, SPECS.id] });
    expect(scope.one('chestnut window manager')).toEqual({
      error: 'Error: vault "chestnut window manager" is not available to this call. Pass one of: "v057f405ba3" (Nutty Maps), "v17447e4d7f" (specs).',
    });
    expect(scope.one('TestVault')).toMatchObject({ error: expect.stringContaining('is not available to this call') });
    expect(scope.many('TestVault')).toMatchObject({ error: expect.stringContaining('Pass one of') });
  });

  it('of two vaults of one name in scope the first in registry order answers; the id tells them apart', () => {
    const twin = { id: 'v9999999999', name: 'specs', exists: true };
    const scope = new ToolScope(registry(twin, SPECS), { scope: [twin.id, SPECS.id] });
    expect(scope.one('specs')).toEqual({ id: twin.id, name: twin.name });
    expect(scope.one(SPECS.id)).toEqual({ id: SPECS.id, name: SPECS.name });
  });

  it('a vault that is not in scope of this call is not found by its name either', () => {
    const scope = new ToolScope(registry(CHESTNUT, SPECS), { scope: [SPECS.id] });
    expect(scope.one('Nutty Maps')).toMatchObject({ error: expect.stringContaining('is not available to this call') });
  });
});
