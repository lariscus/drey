import { mkdirSync, linkSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unreadWorkspaces } from '../../packages/workspace/src/registered';
import type { PiaAccess } from '../../packages/workspace/src/pia-access';
import { judgeOutside, type OutsideWorkspace } from './outside-path';

/** A file opened from Explorer or a plain folder may lie in a workspace that is not open: its lists hold for it. */
let root = '';
const at = (...parts: string[]): string => path.join(root, ...parts);

beforeAll(() => {
  // A workspace names the real place of a folder that has another one (`real`); these lie where they say.
  root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'drey-outside-')));
  for (const folder of ['other/private', 'other/deny', 'other/open', 'other/chats', 'plain']) {
    mkdirSync(at(folder), { recursive: true });
    writeFileSync(at(folder, 'n.md'), 'text');
  }
  symlinkSync(at('other/private'), at('plain/way'), 'junction');
  symlinkSync(at('other'), at('door'), 'junction');
  linkSync(at('other/private/n.md'), at('plain/second.md'));
  writeFileSync(at('other/private/one.md'), 'text');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const PIA: PiaAccess = { default: 'open', folders: { 'main/private': 'local', 'main/deny': 'none' } };
const other = (more: Partial<OutsideWorkspace> = {}): OutsideWorkspace => ({ active: false, pia: PIA, sources: [{ name: 'Other', kind: 'main', vaultId: 'o', path: at('other') }], ...more });
const open: OutsideWorkspace = { active: true, sources: [{ name: 'Mine', kind: 'main', vaultId: 'm', path: 'Z:/mine' }] };
const verdict = async (file: string, reads = false, workspaces: readonly OutsideWorkspace[] = [open, other()]): Promise<string> => {
  const { refusal, private: bound } = await judgeOutside(workspaces, file, reads);
  return refusal ?? (bound ? 'private' : 'open');
};

describe('a file opened from outside the open workspace', () => {
  it('follows the marks of a workspace that is not open: Private needs the switch and binds, Deny is closed', async () => {
    expect(await Promise.all([verdict(at('other/private/one.md')), verdict(at('other/private/one.md'), true), verdict(at('other/deny/n.md'), true), verdict(at('other/open/n.md'))])).toEqual(['closed', 'private', 'closed', 'open']);
  });

  it('is judged where it really lies, and by a new name in a linked folder', async () => {
    expect(await Promise.all([verdict(at('plain/way/one.md')), verdict(at('plain/way/new.md')), verdict(at('door/private/one.md'), true)])).toEqual(['closed', 'closed', 'private']);
    const behindLink = other({ sources: [{ name: 'Other', kind: 'main', vaultId: 'o', path: at('door'), real: at('other') }] });
    expect(await verdict(at('other/private/one.md'), false, [behindLink])).toBe('closed');
  });

  it('a marked folder that is a link closes what it leads to', async () => {
    const plain = other({ pia: { default: 'open', folders: { 'main/linked': 'local' } }, sources: [{ name: 'Other', kind: 'main', vaultId: 'o', path: 'Z:/gone', inner: { linked: at('plain') } }] });
    expect(await verdict(at('plain/n.md'), false, [plain])).toBe('closed');
  });

  it('follows Never read, closed conversations, and lists that cannot be read', async () => {
    expect(await verdict(at('other/open/n.md'), true, [other({ deny: ['open/**'] })])).toBe('closed');
    expect(await verdict(at('other/chats/n.md'))).toBe('closed');
    expect(await verdict(at('other/open/n.md'), true, [other({ piaUnreadable: true })])).toBe('closed');
    expect(await verdict(at('other/open/n.md'), true, [other({ denyUnreadable: true })])).toBe('closed');
    expect(await verdict(at('plain/n.md'), true, unreadWorkspaces([{ id: 'v', name: 'V', path: 'Z:/v' }]))).toBe('closed');
  });

  it('the strict answer wins where two workspaces hold it', async () => {
    const allows = other({ active: true, pia: { default: 'open' } });
    expect(await verdict(at('other/private/one.md'), false, [allows, other()])).toBe('closed');
  });

  it('a file with a second name on disk and a secret are left out; one no workspace holds rides', async () => {
    expect(await Promise.all([verdict(at('plain/second.md'), true), verdict(at('plain/.env')), verdict(at('plain/n.md'))])).toEqual(['linked', 'secret', 'open']);
  });
});
