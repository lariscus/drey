import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ShownFolders } from './shown-folders';

const root = path.resolve('/photos/2026');
const hostOf = (address: string): string => new URL(address).hostname;

describe('ShownFolders', () => {
  it('serves what lies in the folder and nothing beside it', () => {
    const folders = new ShownFolders();
    const host = hostOf(folders.show(root).address);
    expect(folders.resolve(host, 'may/a b.jpg')).toBe(path.join(root, 'may', 'a b.jpg'));
    for (const outside of ['', '../2025/a.jpg', 'may/../../a.jpg', path.resolve('/photos/2026-private/a.jpg')]) {
      expect(folders.resolve(host, outside)).toBeNull();
    }
  });

  it('gives every call an address of its own, which ends alone', () => {
    const folders = new ShownFolders();
    const first = folders.show(root);
    const second = folders.show(root);
    first.end();
    expect(folders.resolve(hostOf(first.address), 'a.jpg')).toBeNull();
    expect(folders.resolve(hostOf(second.address), 'a.jpg')).toBe(path.join(root, 'a.jpg'));
  });

  it('refuses a path that is not full', () => {
    expect(() => new ShownFolders().show('photos')).toThrow('Not a full path');
  });
});
