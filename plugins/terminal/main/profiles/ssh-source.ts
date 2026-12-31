import path from 'node:path';
import { resolveExecutable } from './command-line';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

/** A line of an ssh config as keyword and arguments; quotes group, an unquoted `#` ends the line. */
function parseLine(line: string): { keyword: string; args: string[] } | null {
  const match = /^\s*([A-Za-z]+)(?:\s*=\s*|\s+)(.*)$/.exec(line);
  if (match === null) {
    return null;
  }
  const args: string[] = [];
  for (const [, quoted, bare] of match[2]!.matchAll(/"([^"]*)"|([^\s"]+)/g)) {
    if (bare?.startsWith('#')) {
      break;
    }
    args.push(quoted ?? bare!);
  }
  return { keyword: match[1]!.toLowerCase(), args };
}

/** A name that is one host: no pattern, and nothing ssh would read as an option. */
function isHostName(name: string): boolean {
  return name !== '' && !name.startsWith('-') && !/[*?!]/.test(name);
}

function globPattern(segment: string): RegExp {
  const source = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${source}$`, 'i');
}

/** The files an `Include` argument names, as ssh reads a user config: relative to `~/.ssh`, wildcards sorted. */
function includedFiles(host: DetectionHost, argument: string, homedir: string, paths: typeof path.win32): string[] {
  const expanded = argument.replace(/^~(?=$|[\\/])/, homedir);
  const full = paths.resolve(paths.join(homedir, '.ssh'), expanded);
  const root = paths.parse(full).root;
  let found = [root];
  for (const segment of full.slice(root.length).split(paths.sep)) {
    found = /[*?]/.test(segment)
      ? found.flatMap((dir) => {
          const pattern = globPattern(segment);
          return host.listDir(dir).filter((name) => pattern.test(name)).sort().map((name) => paths.join(dir, name));
        })
      : found.map((dir) => paths.join(dir, segment));
  }
  return found;
}

/** The host names of `~/.ssh/config` and the files it includes, in the order ssh reads them. */
export function sshHostNames(host: DetectionHost, homedir: string, platform: NodeJS.Platform): string[] {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const names = new Set<string>();
  const read = new Set<string>();
  const visit = (file: string): void => {
    if (read.has(file)) {
      return;
    }
    read.add(file);
    for (const line of host.readText(file)?.split(/\r?\n/) ?? []) {
      const parsed = parseLine(line);
      if (parsed?.keyword === 'host') {
        parsed.args.filter(isHostName).forEach((name) => names.add(name));
      } else if (parsed?.keyword === 'include') {
        parsed.args.flatMap((argument) => includedFiles(host, argument, homedir, paths)).forEach(visit);
      }
    }
  };
  visit(paths.join(homedir, '.ssh', 'config'));
  return [...names];
}

/** The ssh program: Windows' own OpenSSH, else the one on PATH; elsewhere PATH finds it at the start. */
function sshProgram(host: DetectionHost, platform: NodeJS.Platform): string | null {
  if (platform !== 'win32') {
    return 'ssh';
  }
  const systemRoot = host.env['SystemRoot'] ?? host.env['SYSTEMROOT'] ?? 'C:\\Windows';
  const own = path.win32.join(systemRoot, 'System32', 'OpenSSH', 'ssh.exe');
  return host.exists(own) ? own : resolveExecutable('ssh.exe', host.env, (file) => host.exists(file));
}

/** One profile per host of the owner's ssh config: `ssh <name>` as an argument list, never a shell line. */
export function sshProfiles(host: DetectionHost, homedir: string, platform: NodeJS.Platform): readonly FoundProfile[] {
  const file = sshProgram(host, platform);
  if (file === null) {
    return [];
  }
  return sshHostNames(host, homedir, platform).map((name) => ({
    id: `ssh:${name}`,
    name,
    kind: 'custom' as const,
    source: 'ssh' as const,
    file,
    args: [name],
  }));
}
