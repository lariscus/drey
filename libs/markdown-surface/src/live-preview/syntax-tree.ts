import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { Tree } from '@lezer/common';

const PARSE_BUDGET_MS = 50;

/**
 * The syntax tree of the whole document. A new state parses only its
 * beginning up front and the rest in the background, so `syntaxTree`
 * alone may end before the position asked about; this finishes the
 * parse (within the budget) first. Whatever draws from the tree and
 * whatever later looks a drawn thing up must both use it.
 */
export function completeSyntaxTree(state: EditorState, budgetMs: number = PARSE_BUDGET_MS): Tree {
  return ensureSyntaxTree(state, state.doc.length, budgetMs) ?? syntaxTree(state);
}
