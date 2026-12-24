/**
 * Pure outline scanning + tree building for the Outline panel. The panel
 * is renderer-only, so this module serves the renderer and its unit
 * tests; it lives in `shared/` like every plugin's pure logic.
 *
 * What a heading is comes from the core's `noteHeadings`, the definition
 * that also addresses the sections other plugins put chips on, so a row and
 * its chip can not disagree about a code block or the frontmatter.
 */
import { noteHeadings, type NoteHeading } from '../../../shared/markdown/note-sections.js';

export type OutlineEntry = NoteHeading;

/** One node of the outline tree: an entry plus its nested subsections. */
export interface OutlineNode {
  readonly entry: OutlineEntry;
  /**
   * Stable identity across re-scans: the ancestor title chain plus an
   * occurrence index. Line numbers shift while editing; title chains do
   * not, so expand/collapse state survives every re-render.
   */
  readonly key: string;
  readonly children: OutlineNode[];
}

/** Every heading in `content`, in document order. */
export function scanOutline(content: string): readonly OutlineEntry[] {
  return noteHeadings(content);
}

/** Builds the heading tree: a node's children are the following deeper headings. */
export function buildOutlineTree(entries: readonly OutlineEntry[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  const occurrences = new Map<string, number>();

  for (const entry of entries) {
    while (stack.length > 0 && stack[stack.length - 1].entry.level >= entry.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    const chain = parent === undefined ? entry.title : `${parent.key}\u0000${entry.title}`;
    const nth = occurrences.get(chain) ?? 0;
    occurrences.set(chain, nth + 1);
    const node: OutlineNode = {
      entry,
      key: `${chain}\u0000${nth}`,
      children: [],
    };
    if (parent === undefined) {
      roots.push(node);
    } else {
      parent.children.push(node);
    }
    stack.push(node);
  }
  return roots;
}

/**
 * Which section of its text each level-2/3 heading is, by line: 0 for the
 * first section titled "Goal", 1 for the second — the address a plugin's
 * `SectionState` uses (SDK 1.69), so a repeated heading stays unambiguous.
 */
export function sectionOccurrences(entries: readonly OutlineEntry[]): Map<number, number> {
  const seen = new Map<string, number>();
  const out = new Map<number, number>();
  for (const entry of entries) {
    if (entry.level === 2 || entry.level === 3) {
      const nth = seen.get(entry.title) ?? 0;
      seen.set(entry.title, nth + 1);
      out.set(entry.line, nth);
    }
  }
  return out;
}

/** Every node of `nodes` that has children, depth-first (for collapse-all). */
export function parentKeys(nodes: readonly OutlineNode[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly OutlineNode[]): void => {
    for (const node of list) {
      if (node.children.length > 0) {
        out.push(node.key);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return out;
}
