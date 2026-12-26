import type { Tree } from '@lezer/common';
import { GFM, type MarkdownParser, parser } from '@lezer/markdown';
import { linkGrammar } from './link-grammar';

let grammar: MarkdownParser | null = null;

/** A text as the editor's own grammar sees it, for whoever has no editor at hand. */
export function markdownTree(text: string): Tree {
  grammar ??= parser.configure([GFM, ...linkGrammar]);
  return grammar.parse(text);
}
