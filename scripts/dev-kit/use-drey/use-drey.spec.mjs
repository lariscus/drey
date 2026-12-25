import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { filesBelow, writeManifest } from '../manifest.mjs';
import { tarOf } from '../tar-write.mjs';
import { useDrey } from './command.mjs';

const PLATFORM = 'test-x64';
let root;
let project;

/** A kit folder that holds one package and one file of the application. */
function kitFolder(name, { drey = '0.8.1', text = 'app', platform = PLATFORM } = {}) {
  const folder = path.join(root, name);
  const files = { 'package.json': JSON.stringify({ name: '@drey/kernel', version: drey, peerDependencies: { yaml: '^2' } }), 'dist/index.js': `// ${text}` };
  mkdirSync(path.join(folder, 'packages'), { recursive: true });
  mkdirSync(path.join(folder, 'app'));
  writeFileSync(path.join(folder, 'app', 'main.js'), text);
  writeFileSync(path.join(folder, 'packages', 'drey-kernel.tgz'), gzipSync(tarOf(Object.entries(files).map(([file, data]) => ({ name: `package/${file}`, data: Buffer.from(data) })))));
  mkdirSync(path.join(folder, 'docs', 'authoring'), { recursive: true });
  writeFileSync(path.join(folder, 'docs', 'authoring', 'ui.md'), text);
  mkdirSync(path.join(folder, 'example'));
  writeFileSync(path.join(folder, 'example', 'package.json'), JSON.stringify({ devDependencies: { electron: '43.0.0', vitest: '4.0.8', yaml: '2.0.0' } }));
  writeManifest(folder, { drey, sdk: '1.211', platform, electron: '43.0.0' });
  return folder;
}

function archiveOf(folder) {
  const files = filesBelow(folder).map((file) => ({ name: `drey-dev-kit/${file}`, data: readFileSync(path.join(folder, file)) }));
  writeFileSync(`${folder}.tgz`, gzipSync(tarOf(files)));
  return `${folder}.tgz`;
}

const use = (...args) => useDrey({ project, args, kits: path.join(root, 'kits'), platform: PLATFORM });
const pinned = () => JSON.parse(readFileSync(path.join(project, 'drey-version.json'), 'utf8')).drey;

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'use-drey-')));
  project = path.join(root, 'project');
  mkdirSync(project);
});
afterEach(() => {
  const link = path.join(project, '.drey-kit');
  if (existsSync(link)) unlinkSync(link);
  rmSync(root, { recursive: true, force: true });
});

describe('use:drey', () => {
  it('takes a kit from an archive or its folder, which are the same Drey, and finds it again without either', () => {
    const folder = kitFolder('kit');
    expect(use(archiveOf(folder), '--take').join('\n')).toMatch(/^Drey 0\.8\.1 \(\w{12}\), SDK 1\.211, is linked and written into drey-version\.json\./);
    const pin = pinned();
    expect(readFileSync(path.join(project, '.drey-kit', 'app', 'main.js'), 'utf8')).toBe('app');
    expect(readFileSync(path.join(project, 'node_modules/@drey/kernel/dist/index.js'), 'utf8')).toBe('// app');
    expect(use(folder)[0]).toMatch(/is linked\.$/);
    rmSync(folder, { recursive: true });
    use();
    expect(pinned()).toBe(pin);
  });

  it("names what the kit's example lists and the project lacks, at the kit's versions, and the Electron this Drey runs in", () => {
    const lines = use(kitFolder('kit'), '--take').join('\n');
    expect(lines).toContain('npm install --save-dev "vitest@4.0.8" "yaml@2.0.0" "electron@43.0.0"');
    for (const [name, version] of [['yaml', '2.0.0'], ['vitest', '4.0.8'], ['electron', '43.0.0']]) {
      mkdirSync(path.join(project, 'node_modules', name), { recursive: true });
      writeFileSync(path.join(project, 'node_modules', name, 'package.json'), JSON.stringify({ version }));
    }
    expect(use()).toHaveLength(2);
  });

  it('copies the guide into the project as files that Git ignores, and leaves a folder of that name alone that is not its own', () => {
    use(kitFolder('one'), '--take');
    const page = path.join(project, '.drey-docs', 'authoring', 'ui.md');
    expect(realpathSync(page)).toBe(page);
    expect(readFileSync(page, 'utf8')).toBe('app');
    expect(readFileSync(path.join(project, '.drey-docs', '.gitignore'), 'utf8')).toMatch(/^\*$/m);
    use(kitFolder('two', { text: 'new' }), '--take');
    expect(readFileSync(page, 'utf8')).toBe('new');
    rmSync(path.join(project, '.drey-docs', '.gitignore'));
    expect(() => use()).toThrow('.drey-docs is in the way');
    expect(readFileSync(page, 'utf8')).toBe('new');
  });

  it('removes a .drey that links into the kits folder, and leaves a real folder or a link elsewhere alone', () => {
    const kit = kitFolder('kit');
    use(kit, '--take');
    const stored = realpathSync(path.join(project, '.drey-kit'));
    const old = path.join(project, '.drey');
    symlinkSync(stored, old, 'junction');
    expect(use().join('\n')).toContain('The link .drey to a kit is removed.');
    expect(existsSync(old)).toBe(false);
    expect(existsSync(path.join(stored, 'kit.json'))).toBe(true);
    mkdirSync(old);
    writeFileSync(path.join(old, 'workspace.md'), 'mine');
    expect(use().join('\n')).not.toContain('is removed');
    expect(readFileSync(path.join(old, 'workspace.md'), 'utf8')).toBe('mine');
    rmSync(old, { recursive: true });
    symlinkSync(kit, old, 'junction');
    use();
    expect(existsSync(old)).toBe(true);
    unlinkSync(old);
  });

  it('refuses another Drey than the project names, and changes nothing', () => {
    use(kitFolder('one'), '--take');
    const pin = pinned();
    expect(() => use(kitFolder('two', { drey: '0.9.0', text: 'new' }))).toThrow(/^The kit is Drey 0\.9\.0 \(\w+\), and drey-version\.json names 0\.8\.1 \(\w+\)\. To change to the kit's: use:drey <kit> --take\.$/);
    expect(pinned()).toBe(pin);
    expect(readFileSync(path.join(project, '.drey-kit', 'app', 'main.js'), 'utf8')).toBe('app');
    use(path.join(root, 'two'), '--take');
    expect(readFileSync(path.join(project, '.drey-kit', 'app', 'main.js'), 'utf8')).toBe('new');
  });

  it('refuses a damaged kit and says what is wrong with it', () => {
    const kit = kitFolder('kit');
    appendFileSync(path.join(kit, 'app', 'main.js'), '!');
    expect(() => use(kit, '--take')).toThrow('is damaged: app/main.js is not the file it was built with. Get it again.');
    rmSync(path.join(kit, 'app', 'main.js'));
    expect(() => use(kit, '--take')).toThrow('app/main.js is missing');
    const archive = archiveOf(kitFolder('whole'));
    writeFileSync(archive, readFileSync(archive).subarray(0, 200));
    expect(() => use(archive, '--take')).toThrow('is damaged: it cannot be unpacked');
    expect(existsSync(path.join(project, 'drey-version.json'))).toBe(false);
  });

  it('refuses a file nobody listed, and an archive that leads out of its folder', () => {
    const kit = kitFolder('kit');
    writeFileSync(path.join(kit, 'extra.js'), '');
    expect(() => use(kit, '--take')).toThrow('extra.js does not belong to it');
    writeFileSync(path.join(root, 'out.tgz'), gzipSync(tarOf([{ name: 'kit/../../evil.js', data: Buffer.alloc(0) }])));
    expect(() => use('../out.tgz', '--take')).toThrow('it names the path kit/../../evil.js');
  });

  it('refuses what is no kit, and a kit for another machine', () => {
    mkdirSync(path.join(root, 'folder'));
    expect(() => use('../folder', '--take')).toThrow('is not a dev kit of Drey');
    expect(() => use('../nothing', '--take')).toThrow('There is no kit at');
    expect(() => use(kitFolder('kit', { platform: 'other-arm64' }), '--take')).toThrow('This kit is for other-arm64, and this machine is test-x64.');
  });

  it('repairs a stored kit that was changed when it gets the kit again, and refuses it until then', () => {
    const kit = kitFolder('kit');
    use(kit, '--take');
    appendFileSync(path.join(project, '.drey-kit', 'app', 'main.js'), '!');
    expect(() => use()).toThrow('app/main.js is not the file it was built with');
    use(kit);
    expect(readFileSync(path.join(project, '.drey-kit', 'app', 'main.js'), 'utf8')).toBe('app');
  });

  it('says what to do when the project names no Drey, a broken one, or one this machine lacks', () => {
    expect(() => use()).toThrow('This project does not say which Drey it uses.');
    expect(() => use(kitFolder('kit'))).toThrow('use:drey <kit> --take writes 0.8.1');
    writeFileSync(path.join(project, 'drey-version.json'), '{ "drey": "latest" }');
    expect(() => use()).toThrow('drey-version.json does not name a Drey.');
    writeFileSync(path.join(project, 'drey-version.json'), `{ "drey": "0.7.0+sha256.${'a'.repeat(64)}" }`);
    expect(() => use()).toThrow('This machine does not have Drey 0.7.0 (aaaaaaaaaaaa) yet.');
  });

  it("does not write into another project's packages through a link", () => {
    const other = path.join(root, 'other', 'node_modules');
    mkdirSync(path.join(other, '@drey'), { recursive: true });
    symlinkSync(other, path.join(project, 'node_modules'), 'junction');
    const kit = kitFolder('kit');
    expect(() => use(kit, '--take')).toThrow('which has another Drey. Run use:drey there');
    expect(existsSync(path.join(other, '@drey', 'kernel'))).toBe(false);
    useDrey({ project: path.join(root, 'other'), args: [kit, '--take'], kits: path.join(root, 'kits'), platform: PLATFORM });
    expect(use(kit, '--take')[0]).toContain('is linked');
    unlinkSync(path.join(root, 'other', '.drey-kit'));
    unlinkSync(path.join(project, 'node_modules'));
  });
});
