/**
 * Where Windows looks for a program that is named without a folder: it takes the folder the program is to run in
 * first, so a file in an opened vault or repository could stand in for `git`. A process that carries
 * {@link SEARCH_VARIABLE} looks on PATH only. What counts is the process that starts a program, not the environment it
 * hands on; only `cmd` reads its own.
 */
import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';

const SEARCH_VARIABLE = 'NoDefaultCurrentDirectoryInExePath';
/** Windows asks only whether the variable is there. This value says that Drey set it and not the user. */
const SET_BY_DREY = 'drey';

const isWindows = process.platform === 'win32';

/** The first act of every process of Drey that starts programs. What the process starts inherits it. */
export function searchProgramsOnPathOnly(): void {
  if (isWindows) {
    process.env[SEARCH_VARIABLE] ??= SET_BY_DREY;
  }
}

/** The variable by itself, for a helper of Drey that gets an environment of its own and may start programs through `cmd`. */
export function pathOnlySearch(windows = isWindows): Record<string, string> {
  return windows ? { [SEARCH_VARIABLE]: SET_BY_DREY } : {};
}

/**
 * The environment for what the user runs or opens (a shell, a command, an agent, an editor, git with its hooks):
 * there a name finds a program in the current folder as it does without Drey, `gradlew` for one.
 */
export function userEnvironment(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const own = SEARCH_VARIABLE.toUpperCase();
  return Object.fromEntries(Object.entries(from).filter(([name, value]) => name.toUpperCase() !== own || value !== SET_BY_DREY));
}

/** A program from the settings: a name for PATH or a full path. A relative path counts from the home folder, never from an opened one. */
export function settledProgram(program: string): string {
  return path.isAbsolute(program) || !/[\\/:]/.test(program) ? program : path.resolve(homedir(), program);
}

/** The file PATH holds for a program's name on Windows, null without one. A PATH entry that is no full path is passed over. */
export function findOnPath(program: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const value = (name: string): string => Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1] ?? '';
  const endings = (value('PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter((ending) => ending !== '');
  const names = [...(path.extname(program) === '' ? [] : [program]), ...endings.map((ending) => program + ending)];
  const folders = value('PATH').split(';').map((folder) => folder.trim().replace(/^"|"$/g, '')).filter((folder) => path.isAbsolute(folder));
  return folders.flatMap((folder) => names.map((name) => path.join(folder, name))).find(isFile) ?? null;
}

function isFile(file: string): boolean {
  try {
    // lstat: an app execution alias (WindowsApps\python.exe) is a link stat cannot follow.
    return !lstatSync(file).isDirectory();
  } catch {
    return false;
  }
}
