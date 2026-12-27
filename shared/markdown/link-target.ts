import type { SyntaxNode } from '@lezer/common';

/** What tells the text of a node: a string's `slice`, or a document's. */
export type Slice = (from: number, to: number) => string;

/** The `(` the target of a link or an image stands behind; null: it is a reference, or has none. */
function opening(node: SyntaxNode, slice: Slice): SyntaxNode | null {
  return node.getChildren('LinkMark').find(({ from, to }) => slice(from, to) === '(') ?? null;
}

/** The target of a link, an image or a reference's definition; an address that only stands in its words is none. */
export function linkTarget(node: SyntaxNode, slice: Slice): SyntaxNode | null {
  if (node.name === 'LinkReference') {
    return node.getChild('URL');
  }
  const opens = opening(node, slice);
  return opens === null ? null : (node.getChildren('URL').find(({ from }) => from > opens.from) ?? null);
}

/** Where the words of a link or an image stand: from behind its first bracket to the one that closes it. */
export function linkWords(node: SyntaxNode, slice: Slice): { readonly from: number; readonly to: number } | null {
  const marks = node.getChildren('LinkMark');
  const opens = opening(node, slice);
  const closes = opens === null ? marks[1] : marks.filter(({ from }) => from < opens.from).at(-1);
  return marks.length < 2 || closes === undefined || closes.from < marks[0]!.to ? null : { from: marks[0]!.to, to: closes.from };
}
