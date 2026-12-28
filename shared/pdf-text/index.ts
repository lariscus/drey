/** The text of a PDF, as Drey reads it for a model: what is asked and answered, and the words for it. */
export { PDF_MAX_BYTES, PDF_MAX_PAGES, isPdfPath } from './types';
export type { PdfFault, PdfPage, PdfReader, PdfReading, PdfSource, PdfWindow } from './types';
export { faultWords, pagesShown, pdfAnswer, pdfWindow, saysNoText, withoutText } from './answer';
export type { PdfArguments } from './answer';
export { attachedPdfLine } from './attached';
export { FIRST_TEXT, isPdfLine, PDF_ATTACHED, PDF_NAMED, pdfLine, scanShownLine, scannedPages } from './named';
