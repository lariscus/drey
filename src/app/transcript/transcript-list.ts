/**
 * The chat transcript's lists (req-989): the run of list lines a reply holds, as one nested `ul`/`ol`. An
 * item two columns or more further in than its list opens a list of its own inside the item before it.
 */
import { el } from './transcript-dom';

export interface ListItem {
  /** Columns before the marker; a tab counts four. */
  readonly indent: number;
  readonly ordered: boolean;
  /** The number an ordered item is written with. */
  readonly start: number;
  readonly text: string;
}

const ITEM = /^([ \t]*)(?:[-*+]|(\d+)[.)])[ \t]+(.*)$/;
const NEST = 2;

export function parseListItem(line: string): ListItem | null {
  const match = ITEM.exec(line);
  if (match === null) {
    return null;
  }
  const number = match[2];
  return {
    indent: match[1]!.replace(/\t/g, '    ').length,
    ordered: number !== undefined,
    start: number !== undefined ? Number.parseInt(number, 10) : 1,
    text: match[3] ?? '',
  };
}

/** Whether `item` goes on in the list `first` opened: inside one of its items, or beside them with the same marker. */
export function belongsTo(first: ListItem, item: ListItem): boolean {
  return item.indent >= first.indent + NEST || item.ordered === first.ordered;
}

interface Level {
  readonly indent: number;
  readonly ordered: boolean;
  readonly node: HTMLElement;
}

function openLevel(item: ListItem): Level {
  const node = el(item.ordered ? 'ol' : 'ul');
  if (item.ordered && item.start !== 1) {
    (node as HTMLOListElement).start = item.start;
  }
  return { indent: item.indent, ordered: item.ordered, node };
}

/** The items as one list; `inline` draws an item's text into its `li`. */
export function listNode(first: ListItem, rest: readonly ListItem[], inline: (parent: HTMLElement, text: string) => void): HTMLElement {
  const levels: Level[] = [openLevel(first)];
  const top = (): Level => levels[levels.length - 1]!;
  const nest = (item: ListItem): void => {
    const level = openLevel(item);
    top().node.lastElementChild!.append(level.node);
    levels.push(level);
  };
  for (const item of [first, ...rest]) {
    while (levels.length > 1 && item.indent < top().indent) {
      levels.pop();
    }
    if (item.indent >= top().indent + NEST) {
      nest(item);
    } else if (levels.length > 1 && item.ordered !== top().ordered) {
      levels.pop();
      nest(item);
    }
    const li = el('li');
    inline(li, item.text);
    top().node.append(li);
  }
  return levels[0]!.node;
}
