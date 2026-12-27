/**
 * Where a line of output names a file and a line in it, as compilers and test runners write it:
 * `path:12`, `path:12:5`, and `path(12,5):` of tsc and dotnet. Whether such a file is there is asked elsewhere: a place
 * only offers the texts that could be the path, the likeliest first.
 */

export interface FilePath {
  readonly path: string;
  /** Where the path begins in the text. */
  readonly start: number;
}

export interface FilePlace {
  readonly line: number;
  readonly column?: number;
  /** Behind the line, or the column. */
  readonly end: number;
  readonly paths: readonly FilePath[];
}

const POSITION = /:(\d{1,7})(?::(\d{1,7}))?(?!\d)|\((\d{1,7})(?:,(\d{1,7}))?(?:,\d{1,7}){0,2}\)(?=:)/g;
/** No file name on Windows holds these, so no path goes over one. */
const NO_PATH = /["<>|*?\t]/g;
const DRIVE = /(?<![A-Za-z])[A-Za-z]:[\\/]/g;
const ADDRESS = /[A-Za-z][\w+.-]+:\/\//;
const LEADING = /^[\s([{'`=,;]+/;
/** A longer line is not searched: it is nothing a compiler wrote. */
const LONGEST = 4000;
const MOST_PLACES = 10;

/**
 * The texts of `before` that could be the path. A path with a drive letter is taken from there, spaces and all, and from
 * nowhere else: a shorter end of it would be another file. Without one: the whole of `before`, what follows its last
 * bracket, and its last word.
 */
function pathsIn(before: string, offset: number): FilePath[] {
  let from = 0;
  for (const match of before.matchAll(NO_PATH)) {
    from = match.index + 1;
  }
  const segment = before.slice(from);
  const drives = [...segment.matchAll(DRIVE)];
  const starts = drives.length > 0 ? [drives.at(-1)!.index] : [0, Math.max(segment.lastIndexOf('('), segment.lastIndexOf('[')) + 1, segment.lastIndexOf(' ') + 1];
  const paths = new Map<number, string>();
  for (const at of starts) {
    const start = at + (LEADING.exec(segment.slice(at))?.[0].length ?? 0);
    const path = segment.slice(start);
    if (path !== '' && !/\s$/.test(path) && !ADDRESS.test(path)) {
      paths.set(start, path);
    }
  }
  return [...paths].map(([start, path]) => ({ path, start: offset + from + start }));
}

export function filePlaces(text: string): FilePlace[] {
  if (text.length > LONGEST) {
    return [];
  }
  const places: FilePlace[] = [];
  let behind = 0;
  for (const match of text.matchAll(POSITION)) {
    const line = Number(match[1] ?? match[3]);
    const column = match[2] ?? match[4];
    const paths = pathsIn(text.slice(behind, match.index), behind);
    behind = match.index + match[0].length;
    if (line > 0 && paths.length > 0) {
      places.push({ line, ...(column === undefined ? {} : { column: Number(column) }), end: behind, paths });
      if (places.length === MOST_PLACES) {
        break;
      }
    }
  }
  return places;
}
