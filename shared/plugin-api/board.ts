/**
 * The board (SDK 1.159, req-891, ADR-0134): the one component every board of lanes is drawn with — the Work
 * board today, any later board of a plugin or of Mission Control. The host owns the look and the DOM
 * (`libs/board-surface/`); a plugin hands it lanes of cards and a card renderer and gets a handle back
 * (`api.ui.createBoard`), in the manner of the transcript (ADR-0110).
 *
 * The core owns what every board needs and nobody writes twice: the lanes on the chrome colour and the cards one
 * step above them; folding a lane to a strip (the name on its side and its count; the choice kept per board as view
 * state); a text filter per lane (the head then counts *n of m*); a sort menu per lane at its button; the `+` where
 * the caller asks for it; dragging a card between lanes and, where a lane allows it, inside its group; and where
 * every lane stands scrolled, over repaints and new mounts. What a card shows is the caller's (`renderCard`).
 *
 * `update` is called with the whole list of lanes every time. A lane keeps its head, its filter field and its scroll
 * position while its `id` stays; its cards are drawn anew.
 */

/** A sort of a lane's menu. Without `compare` it is the order the caller hands — the one a hand reorder writes. */
export interface BoardSort<T extends BoardCard = BoardCard> {
  /** Stable among the lane's sorts; kept per board as view state. */
  readonly id: string;
  /** The menu entry's words. */
  readonly label: string;
  /** Orders two cards; absent = the caller's own order. */
  readonly compare?: (a: T, b: T) => number;
}

/** One card as data; the caller's own fields ride along in `T`. */
export interface BoardCard {
  /** Stable on the board: the drag, the drop and the open name the card by it. */
  readonly key: string;
  /** What the lane's text filter searches (the title and the line under it, say); matched word by word, any case. */
  readonly filterText: string;
  /** How many the card counts for in its lane's head (an order's frame counts its tickets); absent = 1. */
  readonly count?: number;
  /**
   * The surface the core gives the card: `card` the card surface (the default), `frame` a quiet outline around cards
   * the caller draws inside it (`.bs-card` on each), `plain` none.
   */
  readonly look?: 'card' | 'frame' | 'plain';
  /** Where the card may be dragged; absent = it does not move. */
  readonly drag?: BoardCardDrag;
}

export interface BoardCardDrag {
  /** The lanes it may be dropped on, besides its own. */
  readonly lanes?: readonly string[];
  /** Its group inside its lane: a hand reorder moves it among the cards of the same group only (a priority class). */
  readonly group?: string;
}

/** A lane as data. */
export interface BoardLane<T extends BoardCard = BoardCard> {
  /** Stable on the board: the fold, the sort and the filter are kept under it. */
  readonly id: string;
  /** The head's title. */
  readonly name: string;
  readonly cards: readonly T[];
  /** The head's count when no filter narrows it; absent = the cards' counts summed, `''` = no count. */
  readonly countText?: string;
  /** A `+` in the head; its words are its tooltip and accessible name. A click is `onAdd(lane)`. */
  readonly add?: { readonly label: string };
  /** The lane's sort menu; absent or empty = no sort button. */
  readonly sorts?: readonly BoardSort<T>[];
  /** The sort shown until the owner picks another; absent = the first. */
  readonly defaultSort?: string;
  /** Whether a card with a `drag.group` is reordered by hand — only while the lane shows a sort without `compare`. */
  readonly reorder?: boolean;
  /** The words of an empty lane; absent = none. */
  readonly empty?: string;
  /** Drawn under the cards (*Show older*, *n more*); absent = nothing. */
  readonly tail?: readonly HTMLElement[];
  /** An empty lane stands folded until the owner opens it (req-872); default true. */
  readonly foldedWhenEmpty?: boolean;
}

/** A drop: a card moved to another lane, or reordered inside its own (`order`: its group's keys in the new order). */
export interface BoardDrop {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly order?: readonly string[];
}

export interface BoardOptions<T extends BoardCard = BoardCard> {
  /** The board's name for its view state (folds, sorts, filters, scroll); a plugin prefixes its id (`tickets.work`). */
  readonly id: string;
  /** The board's accessible name. */
  readonly label: string;
  /** Draws one card; the core wraps it in the card's surface. */
  renderCard(card: T, lane: string): HTMLElement;
  /** A click or Enter on a card's surface (not on a control inside it); absent = the card handles its own. */
  onOpen?(card: T, lane: string): void;
  onAdd?(lane: string): void;
  onDrop?(drop: BoardDrop): void;
  /** The owner picked another sort; the core already shows it. */
  onSort?(lane: string, sort: string): void;
  /** The lane's filter text changed; the core already narrows the lane. */
  onFilter?(lane: string, text: string): void;
}

export interface BoardHandle<T extends BoardCard = BoardCard> {
  /** Mount it; it fills its parent. */
  readonly element: HTMLElement;
  /** Draws the lanes; a lane keeps its head, its filter field and its scroll position. */
  update(lanes: readonly BoardLane<T>[]): void;
  /** Stops listening; call when the view goes away. Its view state stays for the next board of the same `id`. */
  dispose(): void;
}
