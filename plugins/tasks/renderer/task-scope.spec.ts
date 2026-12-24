/** Which vaults a Tasks-mode query reads (`task-scope.ts`). */
import { describe, expect, it } from 'vitest';
import { taskScopeVaults } from './task-scope.js';

const sorted = (ids: ReadonlySet<string> | null): string[] | null => (ids === null ? null : [...ids].sort());

describe('taskScopeVaults', () => {
  const VAULTS = [{ id: 'v1', active: false }, { id: 'v2', active: true }];

  it('keeps the active vault with the notes folder beside it, or every vault', () => {
    expect(sorted(taskScopeVaults('vault', VAULTS))).toEqual(['v2']);
    expect(sorted(taskScopeVaults('vault', [...VAULTS, { id: 'v3', active: false, notes: true }]))).toEqual(['v2', 'v3']);
    expect(sorted(taskScopeVaults('vault', []))).toEqual([]);
    expect(taskScopeVaults('all', VAULTS)).toBeNull();
  });
});
