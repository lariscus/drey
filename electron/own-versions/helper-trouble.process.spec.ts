/** The helper outside Drey when something goes wrong: it always says so, and touches nothing it cannot judge. Windows only. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { i18n } from '../../shared/i18n';
import { onWindows, useHelperBench } from '../../test-support/own-versions-helper';
import { POWERSHELL, wayBackArguments } from './helper-launch';
import { sha256OfFiles } from './version-files';

const { appFile, ran, startedOnce, boxes, change, put, order, helper, powershell, start, versions } = useHelperBench();
const answers = (...places: number[]): void => writeFileSync(path.join(versions(), 'answers'), places.join('\n'));

/** Holds a file as a virus scanner may; the answer lets go of it. */
async function hold(file: string): Promise<() => Promise<void>> {
  const child = spawn(POWERSHELL, ['-NoProfile', '-Command', "$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); 'held'; [Console]::In.ReadLine() | Out-Null; $f.Dispose()"], { env: { ...process.env, HELD: file }, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  await once(child.stdout, 'data');
  return async () => {
    child.stdin.write('\n');
    await once(child, 'exit');
  };
}

describe('an installer that broke off and left no Drey', () => {
  /** The installer deletes Drey and fails. */
  function breaksOff(): string {
    put('drey');
    const report = order('change.json', { id: 'one', setup: 'setup' });
    writeFileSync(appFile('setup.exit'), '2');
    writeFileSync(appFile('setup.removes'), appFile('drey.exe'));
    return report;
  }

  it('is offered again instead of a wait that leads nowhere, and also the way back', async () => {
    if (!onWindows) return;
    breaksOff();
    answers(0, 2);
    expect(await helper('-Change')).toBe(0);
    expect(boxes()).toEqual(['gone|broke off|Again,Back,Close', 'gone|broke off|Again,Back,Close']);
    expect(ran('setup')).toHaveLength(2);
    expect(change()).toMatchObject({ id: 'one' });
  }, 60_000);

});

describe('a Drey without a window', () => {
  it('does not stand for the new one, which is started beside it', async () => {
    if (!onWindows) return;
    put('drey');
    const report = order('change.json', { id: 'one' });
    writeFileSync(appFile('drey.stays'), '');
    start(appFile('drey.exe'));
    await startedOnce('drey');
    const done = helper('-Change');
    while (ran('drey').length < 2) await pause(20);
    writeFileSync(report, '{}');
    expect(await done).toBe(0);
    rmSync(appFile('drey.stays'));
  }, 60_000);
});

describe('what the helper cannot judge', () => {
  it('a changed package of the way back closes nothing, and a whole one goes back', async () => {
    if (!onWindows) return;
    put('drey');
    const at = path.join(versions(), 'packages', 'crew-1.1.0-rc.1');
    const files = ['main/index.js', 'plugin.json', 'übersicht.md'];
    mkdirSync(path.join(at, 'main'), { recursive: true });
    files.forEach((name) => writeFileSync(path.join(at, name), `text of ${name}`));
    const kept = { name: 'Crew 1.1.0-rc.1', path: at, files, sha256: await sha256OfFiles(at, files) };
    const report = order('way-back.json', { id: 'two', setup: 'older', more: { packages: [kept] } });
    writeFileSync(appFile('older.report'), report);
    answers(0);
    expect(await helper('-Back')).toBe(0);
    expect(ran('older')).toHaveLength(1);
    rmSync(path.join(versions(), 'change.json'));
    writeFileSync(path.join(at, 'main', 'index.js'), 'x');
    answers(0);
    expect(await helper('-Back')).toBe(0);
    expect([boxes().at(-1), ran('older').length, change()]).toEqual(['Crew 1.1.0-rc.1 changed||Close', 1, null]);
  }, 60_000);

  it('an installer another program holds is no changed one: the change stays, and he hears why', async () => {
    if (!onWindows) return;
    put('drey');
    order('change.json', { id: 'one', setup: 'setup' });
    const free = await hold(appFile('setup.exe'));
    expect(await helper('-Change')).toBe(1);
    await free();
    expect(boxes()[0]).toMatch(/^not finished\|.*setup\.exe cannot be read/);
    expect(change()).toMatchObject({ id: 'one' });
    await startedOnce('drey');
  }, 60_000);

});

describe('the Start menu entry where the rules of the computer are strict', () => {
  const entry = (): string[] => wayBackArguments({ folder: versions() }, "Drey's helper may not run").map((part) => part.replace("[void][Windows.Forms.MessageBox]::Show($t, 'Drey')", 'Set-Content -LiteralPath said -Value $t').replace('notepad.exe', () => `'${appFile('editor.exe')}'`));

  it('says so when no unsigned script may run', async () => {
    if (!onWindows) return;
    order('way-back.json', { id: 'two', setup: 'older' });
    await powershell(...entry().map((part) => (part === 'Bypass' ? 'AllSigned' : part)).slice(2));
    expect(readFileSync(path.join(versions(), 'said'), 'utf8').trim()).toBe("Drey's helper may not run");
  }, 60_000);

  it('says so in a text when no unsigned script may run and only the simplest commands are allowed', async () => {
    if (!onWindows) return;
    put('editor');
    const args = entry().map((part) => (part === 'Bypass' ? 'AllSigned' : part)).slice(2);
    await powershell(...args.slice(0, -1), `$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'; ${args.at(-1)!}`);
    await startedOnce('editor');
    expect(readFileSync(ran('editor')[0]!.trim().replaceAll('"', ''), 'utf8')).toContain("Drey's helper may not run");
  }, 60_000);

  it('fits into a shortcut, with the words it really has', () => {
    const folder = 'C:\\Users\\a.rather.long.name\\.drey-engine\\versions';
    expect(wayBackArguments({ folder }, i18n.t('own_versions.box.may_not_run', { folder: `${folder}\\packages` })).join(' ').length).toBeLessThan(1024);
  });

  it('says so when only the simplest commands are allowed, and does not call it another helper', async () => {
    if (!onWindows) return;
    order('way-back.json', { id: 'two', setup: 'older' });
    put('editor');
    const script = `$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'; & '${path.join(versions(), 'own-versions-helper.ps1')}' -Back -Editor '${appFile('editor.exe')}'; exit $LASTEXITCODE`;
    expect(await powershell('-ExecutionPolicy', 'Bypass', '-Command', script)).toBe(4);
    await startedOnce('editor');
    expect(readFileSync(ran('editor')[0]!.trim().replaceAll('"', ''), 'utf8')).toContain('may not run');
    expect([boxes(), existsSync(path.join(versions(), 'helper.lock'))]).toEqual([[], false]);
  }, 60_000);
});
