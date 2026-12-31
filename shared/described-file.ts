/**
 * Files a message never carries as text: a PDF, a Word or an Excel file. Drey opens one, tells the model in one line what
 * it is, and the model reads it with `vault_read`.
 */
import { isOfficeLine, isOfficePath, officeNamed } from './office-files';
import { isPdfLine, isPdfPath, PDF_NAMED } from './pdf-text';

export const isDescribedPath = (path: string): boolean => isPdfPath(path) || isOfficePath(path);

/** Whether the text of the file at `path` in a message is its line. A note may begin with the same words. */
export const isDescribedLine = (path: string, text: string): boolean => isPdfLine(path, text) || (isOfficePath(path) && isOfficeLine(path, text));

/** The line of one of an earlier message, which is not opened again only to describe it. */
export const describedBefore = (path: string): string => (isPdfPath(path) ? PDF_NAMED : officeNamed(path));
