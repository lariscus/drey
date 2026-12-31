/** Word and Excel files, as Drey reads them for a model and makes new ones: what is asked and answered, and the words for it. */
export { OFFICE_ENDINGS, OFFICE_MAX_BYTES, isExcelPath, isOfficePath, isWordPath } from './types';
export type { MadeOffice, NewCell, NewSheet, NewWord, OfficeFault, OfficeMaker, OfficeReader, OfficeReading, OfficeSource, OfficeWindow, SheetName, SheetPart, SheetRow } from './types';
export { officeFaultWords, rowsShown, sheetNames, sheetsAnswer } from './answer';
export { attachedOfficeLine, isOfficeLine, officeNamed } from './named';
export { cellName, cellPlace, columnName, columnNumber, LAST_COLUMN, LAST_ROW, rangeOf, type CellPlace, type CellRange } from './cells';
export { serialOf } from './date-format';
export { builtInFormat, sectionsOf, shownNumber } from './number-format';
