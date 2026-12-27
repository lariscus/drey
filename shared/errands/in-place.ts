/**
 * A result judged where it will stand (ADR-0176): the finished note is read once more, for what is harmless by itself can
 * close the head of the note, run into the text after it, or be a link only there.
 */
import type { SyntaxNode, Tree } from '@lezer/common';
import { frontmatterEnd } from '../frontmatter-end';
import { addressesIn, type Stretch } from './addresses';

const KINDS: readonly (readonly [RegExp, string])[] = [
  [/^(?:FencedCode|CodeBlock)$/, 'the result holds a code block, and an errand writes text only.'],
  [/^(?:HTML|Comment|ProcessingInstruction|Autolink)/, 'the result holds HTML or an address in angle brackets. Write plain text, and a link as [words](address).'],
  [/^Image$/, 'the result holds an image, and an errand writes text only.'],
  [/^LinkReference$/, 'the result holds a link by reference. Write each link as [words](address).'],
];

function kindIn({ tree, from, to }: Stretch): string | null {
  let found: string | null = null;
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.to <= from || node.from >= to) {
        return;
      }
      // What the errand stood in stays; only the words of an image may hold one.
      const mine = node.from >= from || node.name !== 'Image';
      found ??= (mine ? KINDS.find(([kind]) => kind.test(node.name))?.[1] : undefined) ?? null;
      if (node.name === 'MathBlock' && node.to > to) {
        found ??= 'the result opens a formula that takes the text after it. Close it.';
      }
    },
  });
  return found;
}

function cellAt(tree: Tree, at: number): SyntaxNode | null {
  let node: SyntaxNode | null = tree.resolveInner(at, 1);
  while (node !== null && node.name !== 'TableCell') {
    node = node.parent;
  }
  return node;
}

const cellsBeside = (cell: SyntaxNode | null): number => cell?.parent?.getChildren('TableCell').length ?? 0;

export interface InPlace extends Stretch {
  readonly before: { readonly text: string; readonly tree: Tree };
  /** The errand stands in a table's cell. */
  readonly cell: boolean;
  /** What the run opened of the web, and whether it used it at all. */
  readonly opened: ReadonlySet<string>;
  readonly lookedUp: boolean;
}

/** Why the finished note must not be written, in words for the model; null when it may. */
export function problemInPlace(note: InPlace): string | null {
  if (frontmatterEnd(note.text) !== frontmatterEnd(note.before.text)) {
    return 'the result would change the frontmatter of the note.';
  }
  const kind = kindIn(note);
  if (kind !== null) {
    return kind;
  }
  if (note.cell) {
    const cell = cellAt(note.tree, note.from);
    if (cell === null || cell.to < note.to || cellsBeside(cell) !== cellsBeside(cellAt(note.before.tree, note.from))) {
      return 'the result would break the row of the table.';
    }
  }
  const { strange, source } = addressesIn(note, note.opened);
  if (strange !== null) {
    return `the result links to ${strange.slice(0, 200)}, which was not opened in this errand. Link only to pages you read with web_fetch, or to notes.`;
  }
  if (note.lookedUp && !source) {
    return 'you looked on the web, and the result names no source. Add a link to the page it stands on, as [words](address). It must be a page you read with web_fetch; if you could read none, do not write the result, and tell the owner what you found and why it is not certain.';
  }
  return null;
}
