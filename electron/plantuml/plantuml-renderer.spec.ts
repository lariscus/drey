import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlantUmlConfig } from '../../shared/app-config';
import type { PlantUmlStatus } from '../../shared/ipc-api';
import { PlantUmlCache, PlantUmlDiskStore } from './plantuml-cache';
import { PlantUmlLocator } from './plantuml-locator';
import { PlantUmlExit, PlantUmlProcess, PlantUmlRenderer, plantUmlArgs, renderOf } from './plantuml-renderer';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect/></svg>';

/** A spawner whose processes the test ends by hand. */
class FakeJava {
  readonly started: { java: string; args: readonly string[]; stdin: string; killed: boolean; end: (exit: PlantUmlExit) => void }[] = [];

  readonly spawn = (java: string, args: readonly string[], stdin: string): PlantUmlProcess => {
    let end!: (exit: PlantUmlExit) => void;
    const done = new Promise<PlantUmlExit>((resolve) => (end = resolve));
    const entry = { java, args, stdin, killed: false, end };
    this.started.push(entry);
    return {
      done,
      kill: () => {
        entry.killed = true;
        end({ code: null, stdout: '', stderr: '' });
      },
    };
  };
}

function renderer(
  java: FakeJava,
  opts: { status?: PlantUmlStatus; cache?: PlantUmlCache; concurrency?: number } = {},
): PlantUmlRenderer {
  const status = opts.status ?? { java: 'C:/jdk/bin/java.exe', jar: 'C:/tools/plantuml.jar' };
  return new PlantUmlRenderer({
    config: () => ({ jarPath: '', javaPath: '' }),
    locate: () => status,
    jarStamp: () => 1,
    spawn: java.spawn,
    cache: opts.cache ?? new PlantUmlCache(null),
    concurrency: opts.concurrency,
  });
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('PlantUmlRenderer (req-654c)', () => {
  it('answers unavailable without Java or without the jar, and starts nothing', async () => {
    const java = new FakeJava();
    expect(await renderer(java, { status: { java: null, jar: 'x.jar' } }).render('r1', 'A -> B')).toEqual({
      kind: 'unavailable',
      missing: 'java',
    });
    expect(await renderer(java, { status: { java: 'java', jar: null } }).render('r2', 'A -> B')).toEqual({
      kind: 'unavailable',
      missing: 'jar',
    });
    expect(java.started).toHaveLength(0);
  });

  it('runs the jar headless and sandboxed with the wrapped source on stdin, and caches the SVG', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const first = r.render('r1', 'A -> B');
    await tick();
    expect(java.started).toHaveLength(1);
    expect(java.started[0].java).toBe('C:/jdk/bin/java.exe');
    expect(java.started[0].args).toEqual(plantUmlArgs('C:/tools/plantuml.jar'));
    expect(java.started[0].args).toContain('-DPLANTUML_SECURITY_PROFILE=SANDBOX');
    expect(java.started[0].stdin).toBe('@startuml\nA -> B\n@enduml\n');
    java.started[0].end({ code: 0, stdout: `<?xml version="1.0"?>${SVG}`, stderr: '' });
    expect(await first).toEqual({ kind: 'svg', svg: SVG });

    expect(await r.render('r2', 'A -> B')).toEqual({ kind: 'svg', svg: SVG });
    expect(java.started).toHaveLength(1);
  });

  it('shares one process between requests for the same source', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const a = r.render('a', 'X -> Y');
    const b = r.render('b', 'X -> Y');
    await tick();
    expect(java.started).toHaveLength(1);
    java.started[0].end({ code: 0, stdout: SVG, stderr: '' });
    expect(await a).toEqual({ kind: 'svg', svg: SVG });
    expect(await b).toEqual({ kind: 'svg', svg: SVG });
  });

  it('a failure without an SVG answers an error with the last stderr line and is not cached', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const first = r.render('r1', 'A -> B');
    await tick();
    java.started[0].end({ code: 1, stdout: '', stderr: 'Error: Unable to access jarfile\n\n' });
    expect(await first).toEqual({ kind: 'error', message: 'Error: Unable to access jarfile' });
    const again = r.render('r2', 'A -> B');
    await tick();
    expect(java.started).toHaveLength(2);
    java.started[1].end({ code: 0, stdout: SVG, stderr: '' });
    expect(await again).toEqual({ kind: 'svg', svg: SVG });
  });

  it('a cancelled request answers at once; the process is killed when its last waiter cancels', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const a = r.render('a', 'hang');
    const b = r.render('b', 'hang');
    await tick();
    r.cancel('a');
    expect(await a).toEqual({ kind: 'cancelled' });
    expect(java.started[0].killed).toBe(false);
    r.cancel('b');
    expect(await b).toEqual({ kind: 'cancelled' });
    expect(java.started[0].killed).toBe(true);
  });

  it('a cancel during the cache lookup still answers cancelled and starts nothing', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const a = r.render('a', 'early');
    r.cancel('a');
    expect(await a).toEqual({ kind: 'cancelled' });
    await tick();
    expect(java.started).toHaveLength(0);
  });

  it('runs at most `concurrency` processes; a queued render that is cancelled never starts', async () => {
    const java = new FakeJava();
    const r = renderer(java, { concurrency: 1 });
    const first = r.render('1', 'one');
    const second = r.render('2', 'two');
    const third = r.render('3', 'three');
    await tick();
    expect(java.started).toHaveLength(1);
    r.cancel('2');
    expect(await second).toEqual({ kind: 'cancelled' });
    java.started[0].end({ code: 0, stdout: SVG, stderr: '' });
    await first;
    await tick();
    expect(java.started.map((s) => s.stdin)).toEqual(['@startuml\none\n@enduml\n', '@startuml\nthree\n@enduml\n']);
    java.started[1].end({ code: 0, stdout: SVG, stderr: '' });
    expect(await third).toEqual({ kind: 'svg', svg: SVG });
  });

  it('dispose cancels every waiting render', async () => {
    const java = new FakeJava();
    const r = renderer(java);
    const a = r.render('a', 'x');
    await tick();
    r.dispose();
    expect(await a).toEqual({ kind: 'cancelled' });
    expect(java.started[0].killed).toBe(true);
  });
});

describe('renderOf', () => {
  it('prefers an SVG over the exit code (PlantUML draws its syntax errors)', () => {
    expect(renderOf({ code: 200, stdout: SVG, stderr: 'Syntax error' })).toEqual({ kind: 'svg', svg: SVG });
  });

  it('reports a start failure', () => {
    expect(renderOf({ code: null, stdout: '', stderr: '', error: 'spawn java ENOENT' })).toEqual({
      kind: 'error',
      message: 'spawn java ENOENT',
    });
    expect(renderOf({ code: 3, stdout: 'nothing', stderr: '' })).toEqual({ kind: 'error', message: 'exit code 3' });
  });
});

describe('PlantUmlCache on disk', () => {
  let dir: string | null = null;
  afterEach(async () => {
    if (dir !== null) {
      await fs.rm(dir, { recursive: true, force: true });
      dir = null;
    }
  });

  it('keeps a render across instances (a restart) and prunes past its limit', async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'drey-puml-'));
    await new PlantUmlCache(new PlantUmlDiskStore(dir)).set('ab12', SVG);
    expect(await new PlantUmlCache(new PlantUmlDiskStore(dir)).get('ab12')).toBe(SVG);
    expect(await new PlantUmlCache(new PlantUmlDiskStore(dir)).get('cd34')).toBeNull();

    const small = new PlantUmlDiskStore(dir, 1);
    await small.write('ef56', SVG);
    expect((await fs.readdir(dir)).filter((n) => n.endsWith('.svg'))).toHaveLength(1);
  });

  it('forgets the least recently used entry past the memory limit', async () => {
    const cache = new PlantUmlCache(null, 2);
    await cache.set('a', '1');
    await cache.set('b', '2');
    await cache.get('a');
    await cache.set('c', '3');
    expect(await cache.get('b')).toBeNull();
    expect(await cache.get('a')).toBe('1');
  });
});

describe('PlantUmlLocator', () => {
  const none: PlantUmlConfig = { jarPath: '', javaPath: '' };

  function locator(files: string[], env: Record<string, string> = {}, platform: NodeJS.Platform = 'win32'): PlantUmlLocator {
    const set = new Set(files.map((f) => f.toLowerCase()));
    return new PlantUmlLocator({ platform, env, home: platform === 'win32' ? 'C:\\Users\\me' : '/home/me', isFile: (f) => set.has(f.toLowerCase()) });
  }

  it('takes a set path only when it exists — a typo is "not found", not another install', () => {
    const l = locator(['D:\\pu\\plantuml.jar', 'C:\\Users\\me\\plantuml.jar', 'D:\\jdk\\bin\\java.exe']);
    expect(l.locate({ jarPath: 'D:\\pu\\plantuml.jar', javaPath: 'D:\\jdk\\bin\\java.exe' })).toEqual({
      java: 'D:\\jdk\\bin\\java.exe',
      jar: 'D:\\pu\\plantuml.jar',
    });
    expect(l.locate({ jarPath: 'D:\\pu\\plantum.jar', javaPath: '' }).jar).toBeNull();
  });

  it('finds Java through JAVA_HOME before the PATH, and the jar through PLANTUML_JAR or the install folders', () => {
    const l = locator(
      ['C:\\jdk17\\bin\\java.exe', 'C:\\Windows\\java.exe', 'C:\\ProgramData\\chocolatey\\lib\\plantuml\\tools\\plantuml.jar'],
      { JAVA_HOME: 'C:\\jdk17', PATH: 'C:\\Windows;"C:\\other"', ProgramData: 'C:\\ProgramData' },
    );
    expect(l.locate(none)).toEqual({
      java: 'C:\\jdk17\\bin\\java.exe',
      jar: 'C:\\ProgramData\\chocolatey\\lib\\plantuml\\tools\\plantuml.jar',
    });
    expect(locator(['C:\\Windows\\java.exe'], { PATH: 'C:\\Windows' }).locate(none).java).toBe('C:\\Windows\\java.exe');
    expect(locator(['E:\\p.jar'], { PLANTUML_JAR: 'E:\\p.jar' }).locate(none).jar).toBe('E:\\p.jar');
  });

  it('looks in the Linux package folders and finds nothing when nothing is installed', () => {
    expect(locator(['/usr/share/plantuml/plantuml.jar', '/usr/bin/java'], { PATH: '/usr/bin' }, 'linux').locate(none)).toEqual({
      java: '/usr/bin/java',
      jar: '/usr/share/plantuml/plantuml.jar',
    });
    expect(locator([], {}, 'linux').locate(none)).toEqual({ java: null, jar: null });
  });
});
