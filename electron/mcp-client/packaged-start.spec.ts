import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { packagedStart } from './packaged-start';

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-packaged-')));
const [root, data] = [path.join(base, 'package'), path.join(base, 'data')];
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

it('starts in the package and names both folders to the program, but follows no link out of it', () => {
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'run.cmd'), '');
  fs.mkdirSync(path.join(base, 'elsewhere'));
  fs.symlinkSync(path.join(base, 'elsewhere'), path.join(root, 'out'), 'junction');
  const start = (command: string, cwd: string) => packagedStart({ kind: 'stdio', command, args: ['${PLUGIN_DATA}/x'], env: { HERE: '${PLUGIN_ROOT}' }, cwd, root, data }, {});
  expect(start('./run.cmd', '${PLUGIN_ROOT}')).toMatchObject({ command: path.join(root, 'run.cmd'), args: [`${data}/x`], cwd: root, env: { HERE: root, PLUGIN_ROOT: root, PLUGIN_DATA: data } });
  expect(start('./run.cmd', '${PLUGIN_DATA}').cwd).toBe(data);
  expect(() => start('./run.cmd', './out')).toThrow('leads out of the package');
});
