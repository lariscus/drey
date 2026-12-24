import anymatch from 'anymatch';
import { describe, expect, it } from 'vitest';
import { isReservedRootName, VaultScanRules } from './vault-scan-rules';

/**
 * The vault's reserved-root rule (T-0044, ADR-0080): `_`-prefixed
 * folders at the vault root only are machine state (the fleet's
 * `_worktrees/` base) — invisible to the file tree, the md index and
 * the watcher, while `tickets/_meta` (not at the root) stays visible.
 */

describe('isReservedRootName', () => {
  it('reserves the _-prefix, nothing else', () => {
    expect(isReservedRootName('_worktrees')).toBe(true);
    expect(isReservedRootName('_meta')).toBe(true);
    expect(isReservedRootName('tickets')).toBe(false);
    expect(isReservedRootName('daily')).toBe(false);
    expect(isReservedRootName('T-0044')).toBe(false);
  });
});

describe('VaultScanRules', () => {
  const root = '/vault/root';
  const ignoredIn = (vault: string, others: readonly string[] = []) => (p: string) => new VaultScanRules(vault, others).hidesPath(p);
  const ignored = ignoredIn(root);

  it('ignores reserved root folders and everything under them', () => {
    expect(ignored(`${root}/_worktrees`)).toBe(true);
    expect(ignored(`${root}/_worktrees/T-0044`)).toBe(true);
    expect(ignored(`${root}/_worktrees/T-0044/plugins/tickets/main/index.ts`)).toBe(true);
  });

  it('keeps ordinary folders, files and the root itself', () => {
    expect(ignored(root)).toBe(false);
    expect(ignored(`${root}/tickets/T-0001.md`)).toBe(false);
    expect(ignored(`${root}/daily/2026/note.md`)).toBe(false);
  });

  it('a _-folder below the root is NOT reserved -- tickets/_meta stays watched', () => {
    expect(ignored(`${root}/tickets/_meta/pipeline.md`)).toBe(false);
    expect(ignored(`${root}/tickets/_meta/personas/ben/prompt.md`)).toBe(false);
    expect(ignored(`${root}/deep/nested/_other/file.md`)).toBe(false);
  });

  it('ignores dot entries anywhere below the root', () => {
    expect(ignored(`${root}/.git/config`)).toBe(true);
    expect(ignored(`${root}/.drafts/draft.md`)).toBe(true);
    expect(ignored(`${root}/notes/.hidden.md`)).toBe(true);
    expect(ignored(`${root}/notes/note.md.chat.json`)).toBe(false); // not dot-prefixed
  });

  it('paths outside the vault are not ours to judge', () => {
    expect(ignored('/elsewhere/_worktrees/T-0044')).toBe(false);
    expect(ignored('/elsewhere/.git')).toBe(false);
  });

  it('judges a network folder as chokidar names it, with one slash in front', () => {
    const share = '\\\\nas\\notes\\vault';
    const rules = new VaultScanRules(share, [`${share}\\code`]);
    const matcher = anymatch([(p: string) => rules.hidesPath(p)]);
    expect(matcher(`${share}\\.obsidian\\a.md`)).toBe(true);
    expect(matcher(`${share}\\_worktrees\\a.md`)).toBe(true);
    expect(matcher(`${share}\\code\\a.md`)).toBe(true);
    expect(matcher(`${share}\\daily\\a.md`)).toBe(false);
    expect(rules.hidesPath(`${share}\\.git\\config`)).toBe(true);
    expect(rules.hidesEntry({ name: 'code', atRoot: true, fullPath: `${share}\\code` })).toBe(true);
  });

  it('a vault below a dot folder keeps its own content', () => {
    const inside = ignoredIn('/home/.notes/vault');
    expect(inside('/home/.notes/vault/a.md')).toBe(false);
    expect(inside('/home/.notes/vault/.git/config')).toBe(true);
  });

  it('leaves out another vault inside, with everything in it, and nothing named alike', () => {
    const inner = ignoredIn(root, [`${root}/code/app`]);
    expect(inner(`${root}/code/app`)).toBe(true);
    expect(inner(`${root}/code/app/docs/a.md`)).toBe(true);
    expect(inner(`${root}/code`)).toBe(false);
    expect(inner(`${root}/code/app-notes/a.md`)).toBe(false);
  });

  it('hides from a walk what it hides from the watcher', () => {
    const rules = new VaultScanRules(root, [`${root}/code/app`]);
    const cases = [['_worktrees', ''], ['.git', 'daily'], ['_meta', 'tickets'], ['app', 'code'], ['a.md', 'daily']] as const;
    for (const [name, folder] of cases) {
      const fullPath = [root, folder, name].filter((part) => part !== '').join('/');
      expect(rules.hidesEntry({ name, atRoot: folder === '', fullPath }), fullPath).toBe(rules.hidesPath(fullPath));
    }
  });

  it('folds case and slash direction on win32, exact elsewhere', () => {
    const mixed = `${root.replaceAll('/', '\\')}\\_WORKTREES\\T-0044`;
    expect(ignoredIn('/vault/Root')(mixed)).toBe(process.platform === 'win32');
    expect(ignored(`${root}\\_worktrees\\T-0044`)).toBe(true);
  });
});
