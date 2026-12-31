import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * A `gh` for the built app, which starts it by its name from PATH: a node called `gh` takes the first word of a call,
 * `run` or `release`, as its script and finds it in the folder it runs in, the repository. No call leaves the computer.
 */
export class GhStandIn {
  readonly file: string;
  private readonly bin: string;

  constructor(folder: string) {
    this.bin = path.join(folder, 'bin');
    this.file = path.join(folder, 'github.json');
  }

  /** For `launchEnv`. */
  install(): Record<string, string> {
    fs.mkdirSync(this.bin, { recursive: true });
    const gh = path.join(this.bin, process.platform === 'win32' ? 'gh.exe' : 'gh');
    if (!fs.existsSync(gh)) {
      try {
        fs.linkSync(process.execPath, gh);
      } catch {
        fs.copyFileSync(process.execPath, gh); // another drive
      }
    }
    return { PATH: `${this.bin}${path.delimiter}${process.env['PATH'] ?? ''}`, GH_STAND_IN: this.file };
  }

  /** What a seeded repository needs for it. */
  static seed(): Record<string, string> {
    const script = `require(${JSON.stringify(path.resolve(__dirname, '..', '..', 'test-support', 'gh-stand-in.cjs'))});\n`;
    return { 'run.js': script, 'release.js': script, '.gitignore': 'run.js\nrelease.js\nchats/\n' };
  }

  says(state: object): void {
    fs.writeFileSync(this.file, JSON.stringify(state));
  }

  calls(): string[] {
    return fs.existsSync(`${this.file}.calls`) ? fs.readFileSync(`${this.file}.calls`, 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as string[]).slice(0, 2).join(' ')) : [];
  }
}
