import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readOnlyFolderInside, readOnlyFolderOf, type FolderDisk, type MarkedFolder } from './read-only-folders';

const at = (...parts: string[]): string => path.resolve(path.sep, 'disk', ...parts);

/**
 * A disk with these folders and links. One that ignores case answers as Linux does for a USB stick or an NTFS
 * partition: any spelling finds the folder, and its real path keeps the spelling it was asked with.
 */
function disk(ignoresCase: boolean, folders: readonly string[], links: Readonly<Record<string, string>> = {}): FolderDisk {
  const key = (p: string): string => (ignoresCase ? p.toLowerCase() : p);
  const known = [path.parse(at()).root, at(), ...folders].map(key);
  return {
    realpath: (p) => {
      if (!known.includes(key(p))) {
        throw new Error('ENOENT');
      }
      return p;
    },
    linkAt: (p) => links[p] ?? null,
    identity: (p) => (known.includes(key(p)) ? String(known.indexOf(key(p))) : null),
  };
}

const folder = (p: string, readOnly: boolean): MarkedFolder => ({ path: p, name: path.basename(p), readOnly });
const MAIN = folder(at('main'), false);
const ARCHIVE = folder(at('main', 'archive'), true);
const DRAFTS = folder(at('main', 'archive', 'drafts'), false);
const ALL = [MAIN, ARCHIVE, DRAFTS];
const PATHS = ALL.map((one) => one.path);

describe('a read-only folder reached by another spelling', () => {
  it('is the same folder on a disk that ignores case, and another one elsewhere', () => {
    const other = at('MAIN', 'Archive', 'new', 'b.md');
    expect(readOnlyFolderOf(ALL, other, 'content', disk(true, PATHS))).toBe(ARCHIVE);
    // Windows compares drive paths without case whatever the disk says.
    expect(readOnlyFolderOf(ALL, other, 'content', disk(false, PATHS))).toBe(process.platform === 'win32' ? ARCHIVE : null);
  });

  it('leaves the writable folder in it writable', () => {
    expect(readOnlyFolderOf(ALL, at('main', 'ARCHIVE', 'Drafts', 'd.md'), 'content', disk(true, PATHS))).toBeNull();
  });

  it('is found in the folder that is taken away', () => {
    expect(readOnlyFolderInside(ALL, at('MAIN'), disk(true, PATHS))).toBe(ARCHIVE);
    expect(readOnlyFolderInside(ALL, at('other'), disk(true, PATHS))).toBeNull();
  });
});

describe('a link to what does not exist yet', () => {
  it('leads into the read-only folder, also over a second link, while the link itself can go', () => {
    const links = { [at('main', 'one.md')]: path.join('..', 'main', 'two.md'), [at('main', 'two.md')]: at('main', 'archive', 'new.md') };
    const on = disk(false, PATHS, links);
    expect(readOnlyFolderOf(ALL, at('main', 'one.md'), 'content', on)).toBe(ARCHIVE);
    expect(readOnlyFolderOf(ALL, at('main', 'one.md'), 'entry', on)).toBeNull();
  });

  it('that leads back to itself ends', () => {
    const on = disk(false, PATHS, { [at('main', 'a')]: 'b', [at('main', 'b')]: 'a' });
    expect(readOnlyFolderOf(ALL, at('main', 'a'), 'content', on)).toBeNull();
  });
});

it('one folder listed twice is read only when either entry says so', () => {
  const twice = folder(ARCHIVE.path, false);
  for (const folders of [[twice, ARCHIVE], [ARCHIVE, twice]]) {
    expect(readOnlyFolderOf(folders, at('main', 'archive', 'a.md'), 'content', disk(false, PATHS))).toBe(ARCHIVE);
  }
});
