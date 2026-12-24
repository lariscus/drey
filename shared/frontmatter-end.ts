/**
 * Where a note's leading frontmatter is (`specs/frontmatter-schema.md`): a `---` line as the very first line, up to
 * the next `---` line, which blanks may follow. LF and CRLF alike. A block with nothing in it counts. `...` does not
 * close it, a byte order mark is not skipped (a reader that accepts one drops it first), and a block that is never
 * closed is no frontmatter. Without the `yaml` package, so every bundle may load it.
 */
const BLOCK = /^---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/;

export interface FrontmatterBlock {
  /** The lines between the two `---` lines, without the last line's end. */
  readonly yaml: string;
  /** The length of the block with its closing line and that line's end: where the body starts. */
  readonly end: number;
}

export function frontmatterBlock(text: string): FrontmatterBlock | null {
  const match = BLOCK.exec(text);
  return match === null ? null : { yaml: match[1] ?? '', end: match[0].length };
}

/** Where the body starts: 0 when the text has no frontmatter. */
export function frontmatterEnd(text: string): number {
  return frontmatterBlock(text)?.end ?? 0;
}

/** How many lines the frontmatter takes, both `---` lines included. */
export function frontmatterLineCount(text: string): number {
  const block = text.slice(0, frontmatterEnd(text));
  return block === '' ? 0 : block.replace(/\n$/, '').split('\n').length;
}

/**
 * Whether `pos` is inside the frontmatter, or inside one that is still being typed (opened, not closed yet): where an
 * editor offers no body command.
 */
export function inFrontmatterWhileTyping(text: string, pos: number): boolean {
  if (!/^---\r?\n/.test(text)) {
    return false;
  }
  const end = frontmatterEnd(text);
  return end === 0 || pos < end || (pos === end && text[end - 1] !== '\n');
}
