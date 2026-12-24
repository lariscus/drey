import { describe, expect, it } from 'vitest';
import type { VaultFileEntry } from '../ipc-api';
import { spelledAs } from './vault-reading';

const file = (relativePath: string): VaultFileEntry => ({ name: relativePath.split('/').at(-1)!, relativePath, type: 'file' });
const folder = (relativePath: string, ...children: VaultFileEntry[]): VaultFileEntry => ({ name: relativePath.split('/').at(-1)!, relativePath, type: 'directory', children });

describe('spelledAs', () => {
  const tree = [folder('Work', folder('Work/Sub', file('Work/Sub/n.md'))), file('Old.md')];

  it('names a file or folder as the vault spells it', () => {
    expect(spelledAs(tree, 'old.md')).toBe('Old.md');
    expect(spelledAs(tree, 'work/sub')).toBe('Work/Sub');
    expect(spelledAs(tree, 'gone.md')).toBe('gone.md');
  });

  it('means the folder named exactly where the disk holds both, also an empty one', () => {
    expect(spelledAs([...tree, folder('work')], 'work')).toBe('work');
  });
});
