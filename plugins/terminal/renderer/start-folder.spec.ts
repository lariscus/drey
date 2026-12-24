import { describe, expect, it } from 'vitest';
import { chooseStartFolder } from './start-folder';

describe('where New terminal starts (owner, 2026-11-26: the project folder)', () => {
  it('takes the workspace repository first, then its main folder', () => {
    expect(
      chooseStartFolder([
        { path: 'E:\\Notes\\Drey', exists: true, active: true, kind: 'main' },
        { path: 'E:\\Archive', exists: true, active: false, kind: 'reference' },
        { path: 'E:\\projects\\lariscus', exists: false, active: false, kind: 'repository' },
        { path: 'E:\\projects\\Drey', exists: true, active: false, kind: 'repository' },
      ]),
    ).toBe('E:\\projects\\Drey');
    expect(chooseStartFolder([{ path: 'E:\\Notes\\Drey', exists: true, active: true, kind: 'main' }])).toBe('E:\\Notes\\Drey');
  });

  it('takes the active vault without a workspace, never a reference folder, and null without any', () => {
    expect(
      chooseStartFolder([
        { path: 'C:\\Other', exists: true, active: false },
        { path: 'C:\\Vault', exists: true, active: true },
      ]),
    ).toBe('C:\\Vault');
    expect(chooseStartFolder([{ path: 'E:\\Archive', exists: true, active: true, kind: 'reference' }])).toBeNull();
    expect(chooseStartFolder([])).toBeNull();
  });
});
