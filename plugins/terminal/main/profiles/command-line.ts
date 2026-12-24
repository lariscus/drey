import path from 'node:path';

/**
 * Command lines as Windows Terminal stores them (req-601c):
 * `%NAME%` expanded from the environment, split into the program and its
 * arguments the way `CommandLineToArgvW` reads quotes, and the program
 * resolved to a full path — node-pty finds a bare `pwsh` only with its
 * extension (found in req-601a). Pure: the file check is passed in.
 */

/** `%SystemRoot%\x` → `C:\Windows\x`; an unknown name stays as written. Names compare case-insensitively. */
export function expandEnv(value: string, env: Readonly<Record<string, string | undefined>>): string {
  const lookup = new Map(Object.entries(env).map(([name, v]) => [name.toUpperCase(), v]));
  return value.replace(/%([^%]+)%/g, (whole, name: string) => lookup.get(name.toUpperCase()) ?? whole);
}

/** Splits a command line into words; double quotes group, `\"` is a literal quote. */
export function splitCommandLine(line: string): string[] {
  const words: string[] = [];
  let current = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '\\' && line[i + 1] === '"') {
      current += '"';
      started = true;
      i++;
    } else if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted && /\s/.test(ch)) {
      if (started) {
        words.push(current);
        current = '';
        started = false;
      }
    } else {
      current += ch;
      started = true;
    }
  }
  if (started) {
    words.push(current);
  }
  return words;
}

/**
 * A program name → a full path: an absolute or relative path with an
 * extension is taken as it is when it exists; a bare name is looked up on
 * PATH with PATHEXT. Null when nothing exists.
 */
export function resolveExecutable(
  program: string,
  env: Readonly<Record<string, string | undefined>>,
  exists: (file: string) => boolean,
): string | null {
  const win = path.win32;
  const extensions = (env['PATHEXT'] ?? env['Pathext'] ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((ext) => ext !== '');
  const candidates = (base: string): string[] =>
    win.extname(base) !== '' ? [base] : [base, ...extensions.map((ext) => base + ext.toLowerCase())];
  if (win.isAbsolute(program) || program.includes('\\') || program.includes('/')) {
    return candidates(program).find(exists) ?? null;
  }
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(';').filter((dir) => dir !== '');
  for (const dir of dirs) {
    const hit = candidates(win.join(dir, program)).find(exists);
    if (hit !== undefined) {
      return hit;
    }
  }
  return null;
}

/** A stored command line → the program's full path and its arguments; null when the program is not here. */
export function parseCommandLine(
  line: string,
  env: Readonly<Record<string, string | undefined>>,
  exists: (file: string) => boolean,
): { file: string; args: string[] } | null {
  const [program, ...args] = splitCommandLine(expandEnv(line, env));
  if (program === undefined || program === '') {
    return null;
  }
  const file = resolveExecutable(program, env, exists);
  return file === null ? null : { file, args };
}
