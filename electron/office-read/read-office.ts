/** The text of a Word or Excel file. What is in it decides what it is, not its name. It runs in the program of its own (`office-program.ts`). */
import type { OfficeReading, OfficeWindow } from '../../shared/office-files';
import { OfficeError, OfficePackage } from './office-package';
import { readSheets } from './sheets';
import { readWord } from './word';
import { childOf, descendant, nodesOf, textOf } from './xml';

const TITLE_MAX = 200;

function titleOf(file: OfficePackage, start: ReturnType<OfficePackage['relations']>): { readonly title?: string } {
  const title = textOf(descendant(file.related(start, 'core-properties') ?? undefined, 'title'));
  // Drey sets it in quotes between brackets; it must not end them.
  const safe = title.replace(/[\p{Cc}\p{Cf}\s"[\]]+/gu, ' ').trim().slice(0, TITLE_MAX);
  return safe === '' ? {} : { title: safe };
}

export function readOffice(bytes: Uint8Array, window: OfficeWindow): OfficeReading {
  try {
    const file = OfficePackage.open(bytes);
    const start = file.relations('');
    const main = [...start.values()].find(({ type }) => type === 'officeDocument')?.target;
    if (main === undefined) {
      throw new OfficeError('damaged');
    }
    if (main.endsWith('.bin')) {
      throw new OfficeError('old-format');
    }
    const root = nodesOf(file.tree(main) ?? undefined)[0];
    if (root?.name === 'document' && childOf(root, 'body') !== undefined) {
      return { kind: 'word', ...titleOf(file, start), ...readWord(file, main, root) };
    }
    if (root?.name === 'workbook') {
      return { kind: 'sheets', ...titleOf(file, start), ...readSheets(file, { part: main, workbook: root }, window) };
    }
    throw new OfficeError('damaged');
  } catch (error) {
    return { kind: 'unreadable', fault: error instanceof OfficeError ? error.fault : 'damaged' };
  }
}
