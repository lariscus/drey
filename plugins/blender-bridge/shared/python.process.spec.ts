/**
 * The programs that tell one running Blender from another, run by a real Python with an empty stand-in for `bpy`.
 * Needs Python 3 on the PATH.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { approvedCodeProgram, importProgram, instanceProgram } from './python-instance';
import { readResult } from './python';

const PYTHON = ['python3', 'python'].find((name) => spawnSync(name, ['-c', 'import sys; sys.exit(sys.version_info[0] != 3)']).status === 0);
const STUB = "import sys, types\nbpy = types.ModuleType('bpy')\nbpy.app = types.SimpleNamespace(version_string='5.3.0')\nbpy.data = types.SimpleNamespace(filepath='C:/v/flat.blend')\nsys.modules['bpy'] = bpy\n";

/** Runs programs one after another in one process, each with its own namespace as the add-on does. */
function run(prelude: string, ...programs: string[]): unknown[] {
  if (PYTHON === undefined) {
    throw new Error('Python 3 is not on the PATH; this spec needs it.');
  }
  const steps = programs.map((program) => `exec(${JSON.stringify(program)}, {'bpy': bpy})\nprint('--')`);
  const out = spawnSync(PYTHON, ['-'], { input: [STUB, prelude, ...steps].join('\n'), encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  expect(out.stderr).toBe('');
  return out.stdout.split(/--\r?\n/).slice(0, -1).map(readResult);
}

describe('the instance check', () => {
  it('answers the same id while the process lives, another one in the next', () => {
    const [first, again] = run('', instanceProgram(), instanceProgram()) as { id: string; version: string }[];
    expect(again).toEqual(first);
    expect(first).toMatchObject({ version: '5.3.0', file: 'C:/v/flat.blend' });
    expect(first!.id).toMatch(/^[0-9a-f]{32}$/);
    expect((run('', instanceProgram())[0] as { id: string }).id).not.toBe(first!.id);
  });

  it('runs approved code only in the approved process, a script as its main module', () => {
    const mine = "sys._drey_instance = 'mine'";
    const code = { instance: 'mine', source: 'print("ran", __name__, "ü")', file: null, private: false };
    expect(run(mine, approvedCodeProgram({ ...code, file: 'C:/v/build.py', source: 'print("ran", __name__, __file__)' }))).toEqual([{ other: false, output: 'ran __main__ C:/v/build.py\n', exit: null }]);
    expect(run(mine, approvedCodeProgram({ ...code, source: 'import bpy\nprint("ü", bpy.app.version_string)' }))).toEqual([{ other: false, output: 'ü 5.3.0\n', exit: null }]);
    expect(run("sys._drey_instance = 'other'", approvedCodeProgram(code))).toEqual([{ other: true, output: '', exit: null }]);
    expect(run('', approvedCodeProgram(code))).toEqual([{ other: true, output: '', exit: null }]);
  });

  it('answers a sys.exit of the code as a result, and the process goes on', () => {
    const ended = (source: string): string => approvedCodeProgram({ instance: 'mine', source: `import sys\nprint("before")\n${source}`, file: null, private: false });
    const results = run("sys._drey_instance = 'mine'", ended('sys.exit()'), ended('sys.exit(0)'), ended('sys.exit(3)'), ended('sys.exit("no lamp")')) as { output: string; exit: unknown }[];
    expect(results.map((result) => result.exit)).toEqual([{ ok: true, code: 'None' }, { ok: true, code: '0' }, { ok: false, code: '3' }, { ok: false, code: 'no lamp' }]);
    expect(results.every((result) => result.output === 'before\n')).toBe(true);
  });
});

describe('the Private mark', () => {
  const mine = "sys._drey_instance = 'mine'";
  const code = (isPrivate: boolean, instance = 'mine'): string => approvedCodeProgram({ instance, source: 'raise SystemExit(1)', file: null, private: isPrivate });
  const marked = (...programs: string[]): boolean => (run(mine, ...programs, instanceProgram()).at(-1) as { private: boolean }).private;

  it('is set by private code and by a private import, stays, and is not set by others', () => {
    expect(marked()).toBe(false);
    expect(marked(code(false))).toBe(false);
    expect(marked(code(true))).toBe(true);
    expect(marked(code(true), code(false))).toBe(true);
    // Another Blender than the approved one runs nothing and gets no mark.
    expect(marked(code(true, 'other'))).toBe(false);
    const importing = (isPrivate: boolean): string => `try:\n    exec(${JSON.stringify(importProgram('C:/v/x.glb', null, isPrivate))}, {'bpy': bpy})\nexcept AttributeError:\n    pass`;
    expect(marked(importing(false))).toBe(false);
    expect(marked(importing(true))).toBe(true);
  });
});
