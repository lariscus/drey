import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BlockedSitesFile } from './blocked-sites-file';

let folder = '';
beforeEach(() => void (folder = mkdtempSync(path.join(tmpdir(), 'blocked-sites-'))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const at = (): string => path.join(folder, 'blocked-sites.txt');
const write = (text: string | Uint8Array): void => writeFileSync(at(), text);

describe('BlockedSitesFile', () => {
  it('makes the file once, with lines that explain it, and blocks nothing with it', async () => {
    const file = new BlockedSitesFile(folder);
    expect(await file.state()).toEqual({ count: 0 });
    expect(readFileSync(at(), 'utf8').split('\n').map((line) => line.slice(0, 1))).toEqual(['#', '#', '#', '', '']);
  });

  it('keeps a list that lies there already', async () => {
    write('harborbank.example\n');
    expect(await new BlockedSitesFile(folder).state()).toEqual({ count: 1 });
  });

  it('closes everything once the file is gone, after a restart too, until he wrote his sites again', async () => {
    const file = new BlockedSitesFile(folder);
    await file.list();
    rmSync(at());
    expect(await file.list()).toEqual({ fault: 'gone' });
    const later = new BlockedSitesFile(folder);
    expect(await later.list()).toEqual({ fault: 'gone' });
    const opened: string[] = [];
    expect(await later.open(async (one) => (opened.push(one), ''))).toBe(true);
    expect(opened).toEqual([at()]);
    // Made anew, it closes everything still: his sites are not in it.
    expect(await later.state()).toEqual({ fault: 'line', line: 7, text: expect.stringContaining('delete this line') });
    write('harborbank.example\n');
    expect(await later.state()).toEqual({ count: 1 });
    rmSync(at());
    await new BlockedSitesFile(folder).open(async () => '');
    expect(await later.list()).toMatchObject({ fault: 'line' });
  });

  it('takes comments alone for a list he emptied', async () => {
    write('# nothing\n');
    expect(await new BlockedSitesFile(folder).state()).toEqual({ count: 0 });
  });

  it('takes a change with the next question', async () => {
    const file = new BlockedSitesFile(folder);
    await file.list();
    write('harborbank.example\npost.example\n');
    expect(await file.state()).toEqual({ count: 2 });
    write('harborbank.example\nharborbank\n');
    expect(await file.state()).toEqual({ fault: 'line', line: 2, text: 'harborbank' });
    write('post.example\n');
    expect(await file.state()).toEqual({ count: 1 });
  });

  it.each([
    ['nothing at all, as an editor leaves it for a moment', ''],
    ['line breaks alone', '\r\n\n  \n'],
    ['UTF-16', Buffer.from('\uFEFFharborbank.example\n', 'utf16le')],
    ['UTF-16 without its mark', Buffer.from('harborbank.example\n', 'utf16le')],
    ['broken letters', Buffer.from([0x6d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x0a])],
    ['more than a megabyte', `${'# a comment\n'.repeat(100_000)}`],
  ])('closes everything with %s in it', async (_what, text) => {
    const file = new BlockedSitesFile(folder);
    await file.list();
    write(text);
    expect(await file.list()).toEqual({ fault: 'unreadable' });
  });

  it('closes everything where a folder stands in its place, or no file can be made', async () => {
    mkdirSync(at());
    expect(await new BlockedSitesFile(folder).list()).toEqual({ fault: 'unreadable' });
    expect(await new BlockedSitesFile(path.join(folder, 'missing')).list()).toEqual({ fault: 'gone' });
  });
});
