/**
 * A dev kit with two small packages and the registry they come from, on this computer, for specs of *New plugin…*. Its
 * command writes a few files where the real one writes a whole project; the real one has its own check
 * (`npm run check:dev-kit`).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const TAR = process.platform === 'win32' ? path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

/** `use-drey.mjs` of the fake: `<kit> --new <folder> --id <id> --name <name>`, and `<kit> --take` in a project. */
const COMMAND = `import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const [kit, flag, folder, , id, , name] = process.argv.slice(2);
if (flag === '--take') writeFileSync('drey-version.json', '{}');
else {
  mkdirSync(path.join(folder, 'tools'), { recursive: true });
  mkdirSync(path.join(folder, 'plugin'), { recursive: true });
  execFileSync(${JSON.stringify(TAR)}, ['-xf', kit], { cwd: process.env.TEMP });
  const from = path.join(process.env.TEMP, 'drey-dev-kit');
  for (const file of ['package.json', 'package-lock.json', '.gitignore']) cpSync(path.join(from, 'starter', file), path.join(folder, file));
  cpSync(path.join(from, 'use-drey.mjs'), path.join(folder, 'tools', 'use-drey.mjs'));
  writeFileSync(path.join(folder, 'README.md'), '# ' + name + '\\n\\nA plugin for Drey. It loads and does nothing yet.\\n');
  writeFileSync(path.join(folder, 'plugin', 'plugin.json'), JSON.stringify({ id, name, version: '0.1.0' }));
}
`;
const ELECTRON_INSTALLER = "require('node:fs').writeFileSync(require('node:path').join(__dirname, 'installed.txt'), process.env.TEMP);";

export class FakeDevKit {
  /** The archive. */
  readonly file: string;
  /** While set, the registry keeps its answers to itself. */
  held = false;
  readonly asked: string[] = [];
  private waiting: (() => void)[] = [];
  private readonly packages = new Map<string, Buffer>();
  private readonly server = createServer((req, res) => {
    this.asked.push(req.url!);
    const answer = (): void => this.answer(req.url!, res);
    if (this.held && req.url !== '/tiny-1.0.0.tgz') {
      this.waiting.push(answer);
    } else {
      answer();
    }
  });

  /** Without `electron` the project gets everything but that package. */
  constructor(
    private readonly root: string,
    private readonly electron = true,
  ) {
    this.file = path.join(root, 'kit.tgz');
  }

  async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const from = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    this.pack('tiny', { 'index.js': '' });
    if (this.electron) {
      this.pack('electron', { 'install.js': ELECTRON_INSTALLER });
    }
    const entries = [...this.packages].map(([url, data]) => {
      const name = url.slice(1, url.lastIndexOf('-'));
      return [name, { version: '1.0.0', resolved: `${from}${url}`, integrity: `sha512-${createHash('sha512').update(data).digest('base64')}`, dev: true }] as const;
    });
    const devDependencies = Object.fromEntries(entries.map(([name]) => [name, '1.0.0']));
    const lock = { name: 'new', version: '0.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'new', version: '0.0.0', devDependencies }, ...Object.fromEntries(entries.map(([name, entry]) => [`node_modules/${name}`, entry])) } };
    const files = {
      'kit.json': JSON.stringify({ electron: '0.0.1' }),
      'use-drey.mjs': COMMAND,
      'starter/package.json': JSON.stringify({ name: 'new', version: '0.0.0', devDependencies }),
      'starter/package-lock.json': JSON.stringify(lock),
      'starter/.gitignore': 'node_modules/\n',
    };
    this.write('drey-dev-kit', files);
    // As the real one: a ustar archive of files, without entries for the folders.
    execFileSync(TAR, ['--format=ustar', '-czf', this.file, '-C', this.root, ...Object.keys(files).map((name) => `drey-dev-kit/${name}`)]);
    return this;
  }

  /** Sends what was held back, and holds nothing more. */
  release(): void {
    this.held = false;
    this.waiting.splice(0).forEach((answer) => answer());
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private answer(url: string, res: ServerResponse): void {
    const data = this.packages.get(url);
    res.writeHead(data === undefined ? 404 : 200, { 'content-type': 'application/octet-stream' }).end(data);
  }

  private pack(name: string, files: Readonly<Record<string, string>>): void {
    const archive = path.join(this.root, `${name}.tgz`);
    this.write(`${name}/package`, { 'package.json': JSON.stringify({ name, version: '1.0.0' }), ...files });
    execFileSync(TAR, ['-czf', archive, '-C', path.join(this.root, name), 'package']);
    this.packages.set(`/${name}-1.0.0.tgz`, readFileSync(archive));
  }

  private write(folder: string, files: Readonly<Record<string, string>>): void {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(this.root, folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }
}
