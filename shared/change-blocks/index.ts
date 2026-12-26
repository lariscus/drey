/** What changed between two texts of a note, block by block and in tables row by row; pure, no model, no DOM. */
export { placesBetween } from './places';
export { editsFit, overlapping, proposedPlaces, proposedUnits, withEdits, type ProposedUnit } from './proposed';
export { sameChange, standsAlready } from './same-change';
export type {
  BlockKind,
  CellChange,
  ChangedPlace,
  TableColumnPart,
  TablePart,
  TableRowPart,
  TextEdit,
  TextSpan,
  WholeTablePart,
  WholeTableReason,
  WordPiece,
} from './types';
export { withoutPlace } from './undo';
