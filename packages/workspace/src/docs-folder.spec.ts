import { describe, expect, it } from 'vitest';
import { checkDocsFolder } from './docs-folder';

/** req-326: the project's document folder check. */

describe('checkDocsFolder', () => {
  it('normalises a vault-relative folder: slashes, a trailing slash, ./', () => {
    expect(checkDocsFolder('concepts')).toEqual({ ok: true, folder: 'concepts' });
    expect(checkDocsFolder(' work\\concepts/ ')).toEqual({ ok: true, folder: 'work/concepts' });
    expect(checkDocsFolder('./a//b/')).toEqual({ ok: true, folder: 'a/b' });
  });

  it.each([
    ['', 'empty'],
    ['  ', 'empty'],
    ['.', 'empty'],
    ['../outside', '..'],
    ['a/../../b', '..'],
    ['/abs', 'relative'],
    ['C:/abs', 'relative'],
    ['tickets', 'is reserved'],
    ['Tickets/_meta', 'is reserved'],
    ['chats/x', 'not served'],
    ['.drafts', 'dot-folder'],
    ['notes/.hidden', 'dot-folder'],
  ])('refuses %j', (folder, reason) => {
    const checked = checkDocsFolder(folder);
    expect(checked.ok).toBe(false);
    expect(checked.ok ? '' : checked.reason).toContain(reason);
  });

  it('lets a folder that merely contains the reserved word through', () => {
    expect(checkDocsFolder('tickets-notes')).toEqual({ ok: true, folder: 'tickets-notes' });
    expect(checkDocsFolder('docs/tickets')).toEqual({ ok: true, folder: 'docs/tickets' });
  });
});
