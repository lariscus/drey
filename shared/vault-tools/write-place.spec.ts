import { describe, expect, it } from 'vitest';
import { nearestRealPlace, pathFormReason, writePlaceRefusal, type RealPathOf } from './write-place';

const missing = (): Error => Object.assign(new Error('gone'), { code: 'ENOENT' });

/** A vault where `link` leads to `elsewhere/inside`, `out` leaves the vault, and `locked` cannot be resolved. */
const realPathOf: RealPathOf = async (rel) => {
  const known: Record<string, string | null> = { notes: 'notes', link: 'elsewhere/inside', out: null, 'notes/a.md': 'notes/a.md' };
  if (rel === 'locked') {
    throw Object.assign(new Error('busy'), { code: 'EBUSY' });
  }
  if (!(rel in known)) {
    throw missing();
  }
  return known[rel];
};

describe('D-274 — where a change would really land', () => {
  it('resolves an existing file itself', async () => {
    expect(await nearestRealPlace('notes/a.md', realPathOf)).toEqual({ kind: 'at', path: 'notes/a.md' });
  });

  it('judges a path not there yet by its nearest existing folder, the rest appended', async () => {
    expect(await nearestRealPlace('link/new/b.md', realPathOf)).toEqual({ kind: 'at', path: 'elsewhere/inside/new/b.md' });
  });

  it('names a link out of the vault, a folder it cannot resolve, and a path of which nothing exists', async () => {
    expect(await nearestRealPlace('out/x/y.md', realPathOf)).toEqual({ kind: 'outside' });
    expect((await nearestRealPlace('locked/y.md', realPathOf)).kind).toBe('failed');
    expect(await nearestRealPlace('fresh/y.md', realPathOf)).toEqual({ kind: 'none' });
  });

  it('starts at the folder when asked to', async () => {
    const asked: string[] = [];
    await nearestRealPlace('notes/x.md', async (rel) => (asked.push(rel), realPathOf(rel)), { fromParent: true });
    expect(asked).toEqual(['notes']);
  });
});

describe('D-274 — the refusal of a change by where it lands', () => {
  const judge = { denyList: true, gate: (path: string): string | null => (path.startsWith('elsewhere/') ? `Error: ${path} is closed.` : null) };

  it('refuses a link out of the vault for every caller', () => {
    expect(writePlaceRefusal('out/x.md', { kind: 'outside' }, { denyList: false, gate: null })).toMatch(/outside the vault/);
  });

  it('holds the deny list by name and by target, and the gate where it lands', () => {
    expect(writePlaceRefusal('notes/.env', { kind: 'none' }, judge)).toMatch(/deny list/);
    expect(writePlaceRefusal('link/key.md', { kind: 'at', path: 'notes/.ssh/key.md' }, judge)).toMatch(/deny list/);
    expect(writePlaceRefusal('link/b.md', { kind: 'at', path: 'elsewhere/b.md' }, judge)).toBe('Error: elsewhere/b.md is closed.');
  });

  it('lets a plain path through, and a new one below no folder yet', () => {
    expect(writePlaceRefusal('notes/a.md', { kind: 'at', path: 'notes/a.md' }, judge)).toBeNull();
    expect(writePlaceRefusal('notes/a.md', { kind: 'none' }, judge)).toBeNull();
    expect(writePlaceRefusal('notes/a.md', { kind: 'failed', error: new Error('x') }, judge)).toMatch(/could not be checked/);
  });
});

describe('D-274 review round 2 — a link that leads nowhere, and paths no change may take', () => {
  it('refuses to judge past an entry realPath misses but that stands there (a link whose target is gone)', async () => {
    const place = await nearestRealPlace('notes/dangling/x.md', realPathOf, { present: async (rel) => rel === 'notes/dangling' });
    expect(place.kind).toBe('failed');
    expect(await nearestRealPlace('notes/fresh/x.md', realPathOf, { present: async () => false })).toEqual({ kind: 'at', path: 'notes/fresh/x.md' });
  });

  it('names ".." and ":" in a path, and lets any other through', () => {
    expect(pathFormReason('a/../b.md')).toMatch(/climbs out/);
    expect(pathFormReason('notes/linked:s.md')).toMatch(/":"/);
    expect(pathFormReason('notes/a..b.md')).toBeNull();
  });
});
