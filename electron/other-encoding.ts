import * as fs from 'node:fs';
import { isOtherEncoding, OtherEncodingError, utf8TextOf } from '../packages/workspace/src/note-history/other-encoding';
import { i18n } from '../shared/i18n';

/** Passes a failed read or write on; the refusal of a file that is not UTF-8 in the owner's words. */
export function inOwnersWords(error: unknown): never {
  throw isOtherEncoding(error) ? new OtherEncodingError(i18n.t('save.other_encoding')) : error;
}

/** Throws in the owner's words when `file` exists and is not UTF-8, for the writers that run synchronously. */
export function assertUtf8FileSync(file: string): void {
  if (!fs.existsSync(file)) {
    return;
  }
  try {
    utf8TextOf(fs.readFileSync(file));
  } catch (error) {
    inOwnersWords(error);
  }
}
