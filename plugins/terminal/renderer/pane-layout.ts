import type { PaneNode } from './pane-tree';

/**
 * Draws a tab's pane tree (req-601b): a split is a flex row (right) or
 * column (down) with a 1 px `--divider-faint` line between its halves; a
 * leaf is the pane's own element, moved — not rebuilt — so its terminal
 * keeps its screen when the tree changes.
 */
export function buildPaneLayout(node: PaneNode, paneElement: (id: string) => HTMLElement | undefined): HTMLElement {
  if (node.kind === 'leaf') {
    const element = paneElement(node.id);
    if (element === undefined) {
      const empty = document.createElement('div');
      empty.className = 'term-pane';
      return empty;
    }
    return element;
  }
  const split = document.createElement('div');
  split.className = `term-split term-split--${node.direction}`;
  const first = buildPaneLayout(node.first, paneElement);
  const second = buildPaneLayout(node.second, paneElement);
  first.style.flex = `${node.ratio} 1 0`;
  second.style.flex = `${1 - node.ratio} 1 0`;
  const line = document.createElement('div');
  line.className = 'term-split-line';
  split.append(first, line, second);
  return split;
}
