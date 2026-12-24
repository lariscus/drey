/** The files the look guards read: styles, templates and sources, from the repository's root, with forward slashes. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';

/**
 * The folders under the desk's roots (`src/`, `plugins/`, `apps/`, `libs/`) that hold nothing of the desk's own.
 *
 * `vendor` is a plugin's third-party files, served as they are (`plugins/<id>/vendor/`, ADR-0064: the draw.io web
 * app): fetched, gitignored, and in every checkout that built the plugins. Its styles are not Drey's to guard.
 */
export const NOT_THE_DESK: ReadonlySet<string> = new Set(['node_modules', 'dist', 'dist-electron', '.angular', 'vendor']);

function walk(folder: string, wanted: RegExp, out: string[]): string[] {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!NOT_THE_DESK.has(entry.name)) {
        walk(path, wanted, out);
      }
    } else if (wanted.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/**
 * The files below `folders`, without specs and declarations. A folder that is not there adds nothing: a repository has
 * its own part of them, and `folders.spec.ts` holds that each listed one is there and filled.
 */
export function filesIn(folders: readonly string[], wanted: RegExp): string[] {
  return [...new Set(folders.filter((folder) => existsSync(folder)).flatMap((folder) => walk(folder, wanted, [])))];
}

/** The text of a file with `\n` line ends. */
export const textOf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** The text with its comments blanked out. Newlines stay, so a line number of the result is one of the file. */
export function uncommented(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:'"])\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, ' '));
}

/** `file:line: text` for every line of `files` that `bad` says yes to. */
export function linesThat(files: readonly string[], bad: (line: string, file: string) => boolean): string[] {
  return files.flatMap((file) =>
    textOf(file)
      .split('\n')
      .flatMap((line, at) => (bad(line, file) ? [`${file}:${at + 1}: ${line.trim()}`] : [])),
  );
}

export interface CssRule {
  /** The last line of the selector list. */
  readonly selector: string;
  /** The whole list, its white space folded. */
  readonly whole: string;
  readonly body: string;
  readonly line: number;
}

/** The rules of a stylesheet or a style string, without its comments. */
export function rulesIn(file: string): CssRule[] {
  const css = uncommented(textOf(file));
  return [...css.matchAll(/([^{};]*)\{([^{}]*)\}/g)].map((match) => ({
    selector: match[1]!.trim().split('\n').pop()!.trim(),
    whole: match[1]!.trim().replace(/\s+/g, ' '),
    body: match[2]!,
    line: css.slice(0, match.index + match[0].indexOf('{')).split('\n').length,
  }));
}
