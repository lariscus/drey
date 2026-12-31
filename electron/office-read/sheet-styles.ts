/** Which number format each cell style of a workbook has. */
import { builtInFormat } from '../../shared/office-files';
import { childOf, childrenOf, type XmlNode } from './xml';

/** The format of a cell by the number of its style. */
export type FormatOf = (style: string | undefined) => string;

export function formatsOf(styles: XmlNode | undefined): FormatOf {
  const own = new Map(childrenOf(childOf(styles, 'numFmts'), 'numFmt').map(({ attributes }) => [attributes['numFmtId'], attributes['formatCode'] ?? 'General']));
  const cells = childrenOf(childOf(styles, 'cellXfs'), 'xf').map(({ attributes }) => own.get(attributes['numFmtId']) ?? builtInFormat(Number(attributes['numFmtId'] ?? 0)));
  return (style) => cells[Number(style ?? 0)] ?? 'General';
}
