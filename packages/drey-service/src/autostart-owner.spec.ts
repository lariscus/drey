import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autostartOwner, type AutostartOwner } from './autostart-owner';
import { AUTOSTART_LAUNCHER, LAUNCHER_BOM, autostartLauncherScript } from './launch';

/** Dreys of one user share the service's home, so the launcher in it may be another one's. */
let home = '';
const at = (name: string): string => path.join(home, name);
const file = (name: string): string => (writeFileSync(at(name), ''), at(name));
const part = (id: string, entry: string) => ({ id, entry });

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'drey launcher-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** Writes the launcher of a Drey, then asks as the Drey whose service is `mine.js`. */
function ownerOf(launched: { entry: string; plugins?: string; parts?: ReturnType<typeof part>[] }, plugins: string | null = null): Promise<AutostartOwner> {
  writeFileSync(at(AUTOSTART_LAUNCHER), LAUNCHER_BOM + autostartLauncherScript({ ...launched, home, vaultPath: null }), 'utf16le');
  return autostartOwner({ entry: at('mine.js'), home, plugins });
}

describe('whose start with Windows is registered', () => {
  it('none without a launcher', async () => {
    expect(await autostartOwner({ entry: at('mine.js'), home })).toBe('none');
  });

  it('this Drey by its service entry and its plugins folder, also when a part is gone', async () => {
    expect(await ownerOf({ entry: file('mine.js'), parts: [part('crew', at('gone.js'))] })).toBe('ours');
    expect(await ownerOf({ entry: at('mine.js').toUpperCase(), plugins: at('plugins') }, at('plugins'))).toBe('ours');
    expect(await ownerOf({ entry: at('mine.js'), plugins: at('plugins') })).toBe('other');
  });

  it("another checkout's with the same data", async () => {
    expect(await ownerOf({ entry: file('daily.js'), parts: [part('crew', file('crew.js'))] })).toBe('other');
    expect(await ownerOf({ entry: at('daily.js') })).toBe('other');
  });

  it('nobody\'s once the service or every part of it is gone from the disk', async () => {
    expect(await ownerOf({ entry: at('moved.js'), parts: [part('crew', file('crew.js'))] })).toBe('gone');
    file('daily.js');
    expect(await ownerOf({ entry: at('daily.js'), parts: [part('crew', at('gone.js')), part('notes', at('gone-too.js'))] })).toBe('gone');
    expect(await ownerOf({ entry: at('daily.js'), parts: [part('crew', at('gone.js')), part('notes', at('crew.js'))] })).toBe('other');
  });

  it('a Drey whose service runs from a copy is told by its program, and the copy does not outlive it', async () => {
    const start = (app: string, from = file('crew.js')) => autostartLauncherScript({ entry: file('copy.js'), app, home, vaultPath: null, parts: [{ id: 'crew', entry: file('copied.js'), from }] });
    const owner = async (script: string): Promise<AutostartOwner> => {
      writeFileSync(at(AUTOSTART_LAUNCHER), LAUNCHER_BOM + script, 'utf16le');
      return autostartOwner({ entry: at('mine.js'), app: at('drey.exe'), home });
    };
    expect(await owner(start(file('drey.exe')))).toBe('ours');
    expect(await owner(start(file('another.exe')))).toBe('other');
    expect(await owner(start(at('gone.exe')))).toBe('gone');
    expect(await owner(start(at('another.exe'), at('removed.js')))).toBe('gone');
  });

  it.each([['a drive that is not there', '\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\daily.js']])('not gone: %s', async (_name, entry) => {
    expect(await ownerOf({ entry })).toBe('other');
  });

  it("left alone when it is no launcher of Drey's form", async () => {
    writeFileSync(at(AUTOSTART_LAUNCHER), 'MsgBox "hello"', 'utf16le');
    expect(await autostartOwner({ entry: at('mine.js'), home })).toBe('other');
  });
});
