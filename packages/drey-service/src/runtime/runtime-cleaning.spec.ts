import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTOSTART_LAUNCHER, LAUNCHER_BOM, autostartLauncherScript } from '../launch';
import { RuntimeCleaning } from './runtime-cleaning';
import { runtimeFoldersOf } from './runtime-folders';
import { RuntimeUsers } from './runtime-users';

/** A version leaves the runtime folder only when nobody uses it, and nothing else ever does. */
const LATER = 2 * 60 * 60_000;
let home = '';
let alive: number[];

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'drey-runtime-'));
  alive = [1, 2];
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const at = (...steps: string[]): string => path.join(runtimeFoldersOf(home).root, ...steps);
/** A version with a file in it; its file. */
function version(...steps: string[]): string {
  mkdirSync(at(...steps), { recursive: true });
  writeFileSync(at(...steps, 'file.js'), '');
  return at(...steps, 'file.js');
}
const users = (): RuntimeUsers => new RuntimeUsers(home, (pid) => alive.includes(pid));
const clean = (after = LATER): Promise<void> => new RuntimeCleaning({ home, users: users(), log: () => undefined, now: () => Date.now() + after }).clean();

describe('the versions in the runtime folder', () => {
  it('stay while a process uses them, whoever else has left; the others go, an interrupted copy too', async () => {
    const [electron, service, crew] = [version('electron-44'), version('service', 'b'), version('parts', 'crew', 'b')];
    const old = [version('electron-43'), version('service', 'a'), version('parts', 'crew', 'a'), version('.new-1')];
    await users().enter(1, [electron, service, crew]);
    await users().enter(2, [old[2]!]);
    await clean();
    expect([electron, service, crew, old[2]!].map(existsSync)).toEqual([true, true, true, true]);
    expect([old[0]!, old[1]!, old[3]!].map(existsSync)).toEqual([false, false, false]);
    alive = [1];
    await clean();
    expect(existsSync(at('parts', 'crew', 'a'))).toBe(false);
  });

  it('stay while they are young: another Drey may be about to start from them', async () => {
    const fresh = version('service', 'c');
    await clean(60_000);
    expect(existsSync(fresh)).toBe(true);
  });

  it('stay while the start with Windows names them', async () => {
    const [entry, execPath] = [version('service', 'a'), version('electron-43')];
    writeFileSync(path.join(home, AUTOSTART_LAUNCHER), LAUNCHER_BOM + autostartLauncherScript({ entry, execPath, home, vaultPath: null }), 'utf16le');
    await clean();
    expect([entry, execPath].map(existsSync)).toEqual([true, true]);
  });

  it('nothing goes while a running user cannot be read', async () => {
    const old = version('service', 'a');
    mkdirSync(at('users'));
    writeFileSync(at('users', '1.json'), '{');
    await clean();
    expect(existsSync(old)).toBe(true);
  });

  it('nothing goes, and the service goes on, while it cannot note itself', async () => {
    const old = version('service', 'a');
    writeFileSync(at('users'), 'in the way');
    const said: string[] = [];
    await new RuntimeCleaning({ home, log: (line) => said.push(line), now: () => Date.now() + LATER }).keep([version('service', 'b')]);
    expect(existsSync(old)).toBe(true);
    expect(said).toEqual([expect.stringContaining('could not be noted')]);
  });

  it('a strange folder and what a link leads to are left alone', async () => {
    const strange = version('notes');
    const elsewhere = path.join(home, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(path.join(elsewhere, 'mine.txt'), '');
    mkdirSync(at('service'));
    symlinkSync(elsewhere, at('service', 'linked'), 'junction');
    await clean();
    expect([strange, path.join(elsewhere, 'mine.txt')].map(existsSync)).toEqual([true, true]);
  });
});
