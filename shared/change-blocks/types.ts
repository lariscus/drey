/**
 * What the comparison of a note with its text before finds, for whoever shows it or takes it back. The comparison is
 * made by code alone, block by block, so the same two texts always give the same places in the same form.
 *
 * Both texts have LF line breaks; the caller sees to it (`toLf` to compare, `keepEachLineEnding` to write), as the
 * editor's own text has none other.
 */

/** What of the note a place is. */
export type BlockKind =
  | 'frontmatter'
  | 'heading'
  | 'paragraph'
  | 'item'
  | 'quote'
  | 'callout'
  | 'code'
  | 'math'
  | 'table'
  | 'html'
  | 'other'
  /** Blank lines, padding, the number of a list item ({@link ChangedPlace.quiet}). */
  | 'spacing';

/** A stretch of a text: `[from, to)`. */
export interface TextSpan {
  readonly from: number;
  readonly to: number;
}

/** A run of words that stayed, went or came. `from`/`to` say where it stands now; a removed run is a point. */
export interface WordPiece extends TextSpan {
  readonly kind: 'same' | 'removed' | 'inserted';
  readonly text: string;
}

/** One replacement: what stands at `[from, to)` becomes `insert`. */
export interface TextEdit extends TextSpan {
  readonly insert: string;
}

/** One cell of a table row place. Columns count from 0; the texts are the cells' Markdown without the padding. */
export interface CellChange extends TextSpan {
  /** The column now; `null` when the cell stood in a column that is gone. */
  readonly column: number | null;
  /** The column before; `null` when the column is new. */
  readonly beforeColumn: number | null;
  readonly before: string;
  readonly now: string;
  /** As {@link ChangedPlace.pieces}; a short cell (`SHORT_CELL_CHARS`) always has them, all old before all new. */
  readonly pieces: readonly WordPiece[] | null;
}

/**
 * A place inside a table: a row. Rows count as they are drawn: 0 is the header, 1 the first row of the body.
 * A changed row names only its changed cells, a new or removed one all of them.
 */
export interface TableRowPart {
  readonly type: 'row';
  /** The row now; `null` for a removed one. */
  readonly row: number | null;
  /** The row it stands after now: where a removed row is shown. */
  readonly after: number;
  readonly cells: readonly CellChange[];
}

/** A place inside a table: a column that is new, removed, renamed or aligned another way. */
export interface TableColumnPart {
  readonly type: 'column';
  /** The column now; `null` for a removed one. */
  readonly column: number | null;
  readonly beforeColumn: number | null;
  /** The column it stands after now (-1: before the first): where a removed column is shown. */
  readonly after: number;
  /** A removed column's cells, one for every row of now (the header at 0); `''` in a row that is new. */
  readonly cells: readonly string[];
}

/** Why a table is one place as a whole, the old one above the new one. */
export type WholeTableReason =
  /** Fewer than half of the columns (of the table with fewer) are found again. */
  | 'columns'
  /** Fewer than half of the rows (of the table with fewer) are found again. */
  | 'rows'
  /** More than a quarter of the rows of before stand in another order. */
  | 'order'
  /** Only one of the two texts is a table. */
  | 'syntax';

export interface WholeTablePart {
  readonly type: 'whole';
  readonly reason: WholeTableReason;
}

export type TablePart = TableRowPart | TableColumnPart | WholeTablePart;

/**
 * One place that changed. Every offset is one in the text now, unless it says otherwise.
 *
 * A moved block is a removal and an insertion: two places, each with its own way back.
 */
export interface ChangedPlace extends TextSpan {
  /**
   * The same two texts give the same ids. The id hangs on what stood there before and what stands there now, so it
   * stays while other places are taken back.
   */
  readonly id: string;
  /** `words`: a block with {@link pieces}; `block`: a whole one; the others are places in a table, or one as a whole. */
  readonly kind: 'words' | 'block' | 'row' | 'column' | 'table';
  readonly change: 'inserted' | 'removed' | 'changed';
  /**
   * Without a `column` among the places: `[from, to)` replaced by this, for all places last to first, gives the text
   * before byte for byte. An insertion carries its line break in the range, a removal (`from === to`) in this text.
   * One place alone goes through {@link withoutPlace}: a column has a cell in every line, an item of a list takes the
   * numbers below it along, and a block put back beside another neighbour needs its empty line.
   */
  readonly before: string;
  readonly block: BlockKind;
  /**
   * Nothing a reader sees: blank lines, the padding of table cells, spaces at a line's end, the numbers of a list
   * that follow an item put in or taken out above. Neither counted nor drawn, but part of the whole difference.
   */
  readonly quiet: boolean;
  /** The block's own text now, without the line breaks around it; a point for a removal: where it would stand. */
  readonly shown: TextSpan;
  /** The block's own text before, `''` for an insertion, and where that stands in the text before. */
  readonly old: string;
  readonly oldFrom: number;
  /**
   * A changed text word by word, when at least half of the words of before stay; else `null`: the old text stands
   * above the new one in full.
   */
  readonly pieces: readonly WordPiece[] | null;
  /** Where in a table, or why the table as a whole; `null` outside tables. */
  readonly table: TablePart | null;
  /** The way back of this place alone ({@link withoutPlace}): in order, never overlapping. */
  readonly undo: readonly TextEdit[];
}
