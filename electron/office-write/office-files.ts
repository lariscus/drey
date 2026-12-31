/** Makes new Word and Excel files. It opens none, so nothing here reads what somebody else made. */
import type { MadeOffice, NewSheet, NewWord, OfficeMaker } from '../../shared/office-files';
import { excelFile } from './excel';
import { wordFile } from './word-file';

export class OfficeFiles implements OfficeMaker {
  word(document: NewWord): Promise<MadeOffice> {
    return wordFile(document);
  }

  excel(sheets: readonly NewSheet[], title: string): MadeOffice | { readonly mistake: string } {
    return excelFile(sheets, title);
  }
}
