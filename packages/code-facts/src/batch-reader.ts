import type { SourceTree } from './tree-facts';

/** How each object is announced: `git cat-file --batch=<this>` with `<id> <path>` on every line of its input. */
export const BATCH_FORMAT = '%(objectname) %(objecttype) %(objectsize) %(rest)';
/** A tree with more text than this is not read. */
export const MOST_BYTES = 300 * 1024 * 1024;

const LINE_END = 0x0a;

/** The files out of what `git cat-file --batch` printed. An object git does not have is an error, never a gap. */
export function readBatch(printed: Buffer): SourceTree {
  const texts = new Map<string, string>();
  const ids = new Map<string, string>();
  for (let at = 0; at < printed.length; ) {
    const end = printed.indexOf(LINE_END, at);
    const head = printed.toString('utf8', at, end < 0 ? printed.length : end);
    const match = /^([0-9a-f]+) blob (\d+) (.+)$/.exec(head);
    if (match === null || end < 0) {
      throw new Error(`git did not give a file: ${head.slice(0, 200)}`);
    }
    const [, id = '', size = '0', path = ''] = match;
    const start = end + 1;
    if (start + Number(size) > printed.length) {
      throw new Error(`git stopped in the middle of ${path}`);
    }
    texts.set(path, printed.toString('utf8', start, start + Number(size)));
    ids.set(path, id);
    at = start + Number(size) + 1;
  }
  return { texts, ids };
}
