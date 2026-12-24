/** What `arrange` goes by: the nodes of the last update, those of this one in their order, and the day labels between. */
export interface Arrangement {
  readonly before: readonly HTMLElement[];
  readonly next: readonly HTMLElement[];
  readonly labels: ReadonlySet<Element>;
}

/**
 * Puts the transcript's nodes into `column` in their order, moving only what stands elsewhere, and takes away those no
 * longer drawn. Drawing an entry may take an older node away or hand one on to another place (a question card lets go
 * of the open one it replaces), so nothing here goes by where a node of the last update stands.
 */
export function arrange(column: HTMLElement, { before, next, labels }: Arrangement): void {
  const keep = new Set(next);
  for (const node of before) {
    if (!keep.has(node)) {
      node.remove();
    }
  }
  let at = column.firstElementChild;
  for (const node of next) {
    while (at !== null && labels.has(at)) {
      at = at.nextElementSibling;
    }
    if (at === node) {
      at = at.nextElementSibling;
    } else {
      column.insertBefore(node, at);
    }
  }
}
