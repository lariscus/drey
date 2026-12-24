import { frontmatterLineCount } from '../../../shared/frontmatter-end';
import { lineDiff } from '../../../shared/text-diff';

/**
 * The merge nobody is asked about: text typed into a file that another writer goes on writing (a chat note, whose
 * turns come from the chat). A three-way merge by position in `base`, the text the tab last read. Every line either
 * side put in is in the result, the file's first where both put lines at one place; every line either side took out
 * is gone. In the frontmatter each key is settled as a whole ({@link mergeFrontmatter}).
 */
export function mergeTyped(base: string, disk: string, mine: string): string {
  if (mine === base) {
    return disk;
  }
  if (disk === base) {
    return mine;
  }
  const b = splitNote(base);
  const [d, m] = [splitLike(b, disk), splitLike(b, mine)] as const;
  const lines = [...mergeFrontmatter(b, d, m), ...mergeLines(b.body, d.body, m.body)];
  const ends = (text: string): boolean => text === '' || text.endsWith('\n');
  const end = ends(disk) === ends(base) ? mine : disk;
  return lines.join('\n') + (ends(end) && lines.length > 0 ? '\n' : '');
}

interface Fences {
  readonly open: string;
  readonly close: string;
}

interface NoteLines {
  /** The lines between the fences of the leading frontmatter; null without one. */
  readonly head: readonly string[] | null;
  /** The two `---` lines as they stand, so that they are written back unchanged. */
  readonly fences: Fences;
  readonly body: readonly string[];
}

const PLAIN_FENCES: Fences = { open: '---', close: '---' };

function linesOf(text: string): string[] {
  return text === '' ? [] : (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
}

function splitNote(text: string): NoteLines {
  const lines = linesOf(text);
  const count = frontmatterLineCount(text);
  return count === 0
    ? { head: null, fences: PLAIN_FENCES, body: lines }
    : { head: lines.slice(1, count - 1), fences: { open: lines[0]!, close: lines[count - 1]! }, body: lines.slice(count) };
}

/**
 * One side, split where the base's frontmatter is. A side that lacks one of the fences (someone is editing them) has
 * its lines sorted by the base line they stand at, so its frontmatter is not taken for text, nor text for frontmatter.
 */
function splitLike(base: NoteLines, text: string): NoteLines {
  const own = splitNote(text);
  if (base.head === null) {
    return own;
  }
  const whole = [base.fences.open, ...base.head, base.fences.close, ...base.body];
  const close = base.head.length + 1;
  const { removed, added } = editsOf(whole, linesOf(text));
  if (own.head !== null && !removed.has(0) && !removed.has(close)) {
    return own;
  }
  const [head, body, above] = [[] as string[], [] as string[], [] as string[]];
  for (let at = 0; at <= whole.length; at++) {
    const put = added.get(at) ?? [];
    // Text above a fence that still stands is the note's; what replaced the fence is the frontmatter's.
    (at === 0 && !removed.has(0) ? above : at <= close ? head : body).push(...put);
    if (at < whole.length && at !== 0 && at !== close && !removed.has(at)) {
      (at < close ? head : body).push(whole[at]!);
    }
  }
  return { head: own.head === null && head.length === 0 ? null : head, fences: own.head === null ? base.fences : own.fences, body: [...above, ...body] };
}

/** What one side did to the base: the lines it took out, and the lines it put in before a line of the base. */
interface Edits {
  readonly removed: ReadonlySet<number>;
  readonly added: ReadonlyMap<number, readonly string[]>;
}

function editsOf(base: readonly string[], side: readonly string[]): Edits {
  const removed = new Set<number>();
  const added = new Map<number, string[]>();
  // Only the part between the shared start and end is compared: a long chat differs in its last lines.
  let start = 0;
  while (start < base.length && start < side.length && base[start] === side[start]) {
    start++;
  }
  let tail = 0;
  while (tail < base.length - start && tail < side.length - start && base[base.length - 1 - tail] === side[side.length - 1 - tail]) {
    tail++;
  }
  let at = start;
  /** The start of the changed block: what replaces it stands there, before what follows it. */
  let block = start;
  for (const row of rowsOf(base.slice(start, base.length - tail), side.slice(start, side.length - tail))) {
    if (row.type === 'add') {
      added.set(block, [...(added.get(block) ?? []), row.text]);
      continue;
    }
    if (row.type === 'del') {
      removed.add(at);
    }
    at++;
    if (row.type === 'context') {
      block = at;
    }
  }
  return { removed, added };
}

function rowsOf(before: readonly string[], after: readonly string[]): { type: 'context' | 'add' | 'del'; text: string }[] {
  if (before.length === 0 || after.length === 0) {
    return [...before.map((text) => ({ type: 'del' as const, text })), ...after.map((text) => ({ type: 'add' as const, text }))];
  }
  const text = (lines: readonly string[]): string => lines.map((line) => `${line}\n`).join('');
  return lineDiff(text(before), text(after));
}

function mergeLines(base: readonly string[], disk: readonly string[], mine: readonly string[]): string[] {
  if (base.length === 0) {
    // The common start is not known: what both hold is it, so nothing stands there twice.
    const shared = rowsOf(disk, mine).filter((row) => row.type === 'context').map((row) => row.text);
    return shared.length === 0 ? together(disk, mine) : mergeLines(shared, disk, mine);
  }
  const onDisk = editsOf(base, disk);
  const inMine = editsOf(base, mine);
  const result: string[] = [];
  for (let at = 0; at <= base.length; at++) {
    result.push(...together(onDisk.added.get(at) ?? [], inMine.added.get(at) ?? []));
    if (at < base.length && !onDisk.removed.has(at) && !inMine.removed.has(at)) {
      result.push(base[at]!);
    }
  }
  return result;
}

/** What both put at one place: the file's lines, then the typed ones; lines one side already has at its start once. */
function together(disk: readonly string[], mine: readonly string[]): string[] {
  const startsWith = (long: readonly string[], short: readonly string[]): boolean => short.every((line, i) => long[i] === line);
  if (startsWith(disk, mine)) {
    return [...disk];
  }
  return startsWith(mine, disk) ? [...mine] : [...disk, ...mine];
}

const KEY = /^([^\s#][^:]*):/;
const READ_BEFORE = /^(readPrivate:\s*["']?true\b|readForeign:)/;

/** The lines of each top-level key, what is indented under it and the comments after it included; a key given twice counts on. */
function blocksOf(head: readonly string[]): Map<string, string[]> {
  const blocks = new Map<string, string[]>();
  let current = '';
  for (const line of head) {
    const key = KEY.exec(line)?.[1];
    if (key !== undefined) {
      current = key;
      for (let n = 2; blocks.has(current); n++) {
        current = `${key}#${n}`;
      }
    }
    blocks.set(current, [...(blocks.get(current) ?? []), line]);
  }
  return blocks;
}

type Block = readonly string[] | undefined;

/** The side whose block of a key stays: what the chat read (`readPrivate: true`, `readForeign`) first, then the one that changed it, the file before the tab. */
function keptBlock(base: Block, disk: Block, mine: Block): Block {
  const marked = [disk, mine].find((block) => READ_BEFORE.test(block?.[0] ?? ''));
  const same = (block: Block): boolean => block?.join('\n') === base?.join('\n');
  if (marked !== undefined || same(disk)) {
    return marked ?? mine;
  }
  return disk ?? (same(mine) ? undefined : mine);
}

/** The lines `side` put into the block of a key; the key's own line is not one of them. */
function putInto(base: Block, side: Block): string[] {
  const added = [...editsOf(base ?? [], side ?? []).added.values()].flat();
  return added.filter((line) => line !== side?.[0] || !KEY.test(line));
}

/** The fence lines: the file's where it changed them, else the tab's. */
function mergeFences(base: Fences, disk: Fences, mine: Fences): Fences {
  return { open: disk.open === base.open ? mine.open : disk.open, close: disk.close === base.close ? mine.close : disk.close };
}

/**
 * The frontmatter with its fences. A key both changed is the file's, its line given once; the other lines the tab put
 * under it stay after the file's, a key still being typed among them.
 */
function mergeFrontmatter(base: NoteLines, disk: NoteLines, mine: NoteLines): string[] {
  const [b, d, m] = [blocksOf(base.head ?? []), blocksOf(disk.head ?? []), blocksOf(mine.head ?? [])] as const;
  const lines: string[] = [];
  for (const key of new Set([...d.keys(), ...m.keys()])) {
    const [was, onDisk, inMine] = [b.get(key), d.get(key), m.get(key)];
    const kept = keptBlock(was, onDisk, inMine);
    const there = putInto(was, kept);
    const other = kept === inMine ? onDisk : inMine;
    lines.push(...(kept ?? []), ...putInto(was, other).filter((line) => !there.includes(line)));
  }
  const kept = lines.length > 0 || (disk.head !== null && mine.head !== null);
  const { open, close } = mergeFences(base.fences, disk.fences, mine.fences);
  return kept ? [open, ...lines, close] : [];
}
