import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
    await new RuntimeCleaning({ home, users: users(), log: (line) => said.push(line), now: () => Date.now() + LATER }).keep([version('service', 'b')]);
    expect(existsSync(old)).toBe(true);
    expect(said).toEqual([expect.stringContaining('could not be noted')]);
  });

  it('stay while a process of a part runs from them, whatever else is noted under its number', async () => {
    const [mine, first, second, service] = [version('parts', 'crew', 'a'), version('parts', 'crew', 'b'), version('electron-43'), version('service', 'b')];
    const noted = users();
    expect(await noted.keep(1, [mine, first])).toBe(true);
    expect(await noted.keep(1, [second])).toBe(true);
    await noted.enter(1, [service]);
    await clean();
    expect([mine, first, second, service].map(existsSync)).toEqual([true, true, true, true]);
    alive = [];
    await clean();
    expect([mine, first, second, service].map(existsSync)).toEqual([false, false, false, false]);
  });

  it('stay however the note spells them: another case, and another way to the home', async () => {
    if (process.platform !== 'win32') return;
    const [cased, upper, linked, launched] = [version('Parts', 'crew', 'a'), version('service', 'a'), version('parts', 'crew', 'b'), version('service', 'b')];
    const way = path.join(home, 'way');
    symlinkSync(home, way, 'junction');
    const noted = users();
    const throughLink = path.join(way, path.relative(home, linked));
    expect([await noted.keep(1, [cased]), await noted.keep(1, [upper.toUpperCase()]), await noted.keep(1, [throughLink])]).toEqual([true, true, true]);
    expect(await new RuntimeUsers(way, () => true).keep(2, [throughLink])).toBe(true);
    const entry = path.join(way, path.relative(home, launched));
    writeFileSync(path.join(home, AUTOSTART_LAUNCHER), LAUNCHER_BOM + autostartLauncherScript({ entry, execPath: entry, home: way, vaultPath: null }), 'utf16le');
    await clean();
    expect([cased, upper, linked, launched].map(existsSync)).toEqual([true, true, true, true]);
  });

  it('a process asked for again has one note, with the Drey that asked last', async () => {
    const [file, more] = [version('service', 'a'), version('service', 'b')];
    const notes = (): string[] => readdirSync(at('users'));
    for (const app of ['D:/one/drey.exe', 'D:/two/drey.exe']) {
      await new RuntimeUsers(home, () => true, app).keep(1, [file]);
    }
    expect(notes()).toHaveLength(1);
    expect(JSON.parse(readFileSync(at('users', notes()[0]!), 'utf8'))).toEqual({ versions: [path.join('service', 'a')], app: 'D:/two/drey.exe' });
    await users().keep(1, [file, more]);
    expect(notes()).toHaveLength(2);
  });

  it('a yes during a round is kept: noted before it the version stays, after it the answer is no', async () => {
    const [before, during] = [version('service', 'a'), version('service', 'b')];
    const noted = users();
    let late: Promise<boolean> | undefined;
    // Asked for right before the first version goes, when the round has read who is noted.
    const now = (): number => {
      late ??= noted.keep(2, [during]);
      return Date.now() + LATER;
    };
    version('electron-43');
    const early = noted.keep(1, [before]);
    await new RuntimeCleaning({ home, users: noted, log: () => undefined, now }).clean();
    expect([await early, existsSync(before)]).toEqual([true, true]);
    expect([await late, existsSync(during)]).toEqual([false, false]);
  });

  it('no yes for a file that is in no version or gone, for a process that is gone, and for nothing', async () => {
    const [file, outside] = [version('service', 'a'), path.join(home, 'service.js')];
    writeFileSync(outside, '');
    const noted = users();
    const answers = [noted.keep(1, [file, outside]), noted.keep(1, [file, at('service', 'gone', 'file.js')]), noted.keep(3, [file]), noted.keep(1, [])];
    expect(await Promise.all(answers)).toEqual([false, false, false, false]);
    expect(existsSync(at('users'))).toBe(false);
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
