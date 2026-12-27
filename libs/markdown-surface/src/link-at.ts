import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { Edit } from './toolbar-commands';
import { linkHref } from './link-href';
import { linkTarget, linkWords, type Slice } from '../../../shared/markdown/link-target';
import { extractWikilinks } from './wikilink';

/**
 * The link under a position (req-468): the editor context menu's link group
 * -- Open, Edit, Copy, Remove link. Covers what `link-open.ts` makes
 * openable: `[label](target)`, `<autolink>` and a bare GFM URL; a
 * `[[wikilink]]` belongs to the wikilink plugin and is none of these.
 */
export interface LinkAt {
  readonly kind: 'inline' | 'autolink' | 'bare';
  /** The whole construct. */
  readonly from: number;
  readonly to: number;
  /** What it opens ({@link linkHref}). */
  readonly href: string;
  /** The target's span (the part *Edit link* selects). */
  readonly urlFrom: number;
  readonly urlTo: number;
  /** The label's span for an inline link; the visible URL otherwise. */
  readonly labelFrom: number;
  readonly labelTo: number;
}

function insideWikilink(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  return extractWikilinks(line.text).some((occ) => pos >= line.from + occ.index && pos <= line.from + occ.index + occ.length);
}

/** The link `pos` sits on, or `null`. */
export function linkAt(state: EditorState, pos: number): LinkAt | null {
  if (insideWikilink(state, pos)) {
    return null;
  }
  const slice: Slice = (from, to) => state.sliceDoc(from, to);
  let node = syntaxTree(state).resolveInner(pos, 1);
  for (let cur: typeof node | null = node; cur !== null; cur = cur.parent) {
    if (cur.name === 'Link' || cur.name === 'Autolink' || cur.name === 'URL') {
      node = cur;
      break;
    }
  }
  const around = node.name === 'URL' ? node.parent : null;
  // `[see https://x.y]` is brackets around a bare address.
  if (around !== null && (around.name === 'Autolink' || (around.name === 'Link' && linkTarget(around, slice) !== null))) {
    node = around;
  }
  if (node.name === 'Link') {
    const url = linkTarget(node, slice);
    const words = linkWords(node, slice);
    if (url === null || words === null) {
      return null;
    }
    return {
      kind: 'inline',
      from: node.from,
      to: node.to,
      href: linkHref(state.sliceDoc(url.from, url.to), 'target'),
      urlFrom: url.from,
      urlTo: url.to,
      labelFrom: words.from,
      labelTo: words.to,
    };
  }
  if (node.name === 'Autolink') {
    return {
      kind: 'autolink',
      from: node.from,
      to: node.to,
      href: linkHref(state.sliceDoc(node.from, node.to), 'address'),
      urlFrom: node.from + 1,
      urlTo: node.to - 1,
      labelFrom: node.from + 1,
      labelTo: node.to - 1,
    };
  }
  if (node.name === 'URL' && node.parent?.name !== 'Image') {
    return {
      kind: 'bare',
      from: node.from,
      to: node.to,
      href: linkHref(state.sliceDoc(node.from, node.to), node.parent?.name === 'LinkReference' ? 'target' : 'address'),
      urlFrom: node.from,
      urlTo: node.to,
      labelFrom: node.from,
      labelTo: node.to,
    };
  }
  return null;
}

/**
 * *Remove link*: the label stays, the link goes. A bare URL has nothing to
 * remove (`null`; the menu disables the row).
 */
export function removeLinkEdit(state: EditorState, link: LinkAt): Edit | null {
  if (link.kind === 'bare') {
    return null;
  }
  const label = state.sliceDoc(link.labelFrom, link.labelTo);
  return { from: link.from, to: link.to, insert: label, selFrom: link.from, selTo: link.from + label.length };
}
