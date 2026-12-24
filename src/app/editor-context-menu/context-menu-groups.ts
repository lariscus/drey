import type { ContextMenuItem } from '../../../shared/plugin-api/renderer';

/** The contributed rows of one open, sorted by what they act on (req-440, req-468). */
export interface ContextMenuGroups {
  /** Actions on the selected text, after the clipboard rows: the plugins', then the base's (*Add comment*). */
  readonly selection: readonly ContextMenuItem[];
  /** Actions on the clicked element at the menu's end (an image's *Recognize text*, *Edit diagram*). */
  readonly element: readonly ContextMenuItem[];
}

/**
 * Sorts the registry's head (base) and tail (plugin) rows into the selection group and the element
 * rows. A `document` row (*Git history…*) is no context-menu row at all: it lives in the editor's …
 * menu (`documentMenuRows`). A row without `run` is dropped; the selection group is empty without a
 * selection.
 */
export function contextMenuGroups(
  grouped: { readonly head: readonly ContextMenuItem[]; readonly tail: readonly ContextMenuItem[] },
  hasSelection: boolean,
): ContextMenuGroups {
  const runnable = (items: readonly ContextMenuItem[]): readonly ContextMenuItem[] => items.filter((item) => item.run !== undefined);
  const head = runnable(grouped.head);
  const tail = runnable(grouped.tail);
  const inSelection = (item: ContextMenuItem): boolean => item.group === 'selection';
  const onElement = (item: ContextMenuItem): boolean => item.group === undefined;
  return {
    selection: hasSelection ? [...tail.filter(inSelection), ...head.filter(inSelection)] : [],
    element: [...head.filter(onElement), ...tail.filter(onElement)],
  };
}

/** The `document` rows for the … menu → *Document*: base rows first, then the plugins'. */
export function documentMenuRows(grouped: { readonly head: readonly ContextMenuItem[]; readonly tail: readonly ContextMenuItem[] }): readonly ContextMenuItem[] {
  return [...grouped.head, ...grouped.tail].filter((item) => item.group === 'document' && item.run !== undefined);
}
