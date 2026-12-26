// i18n: catalog
import { i18n, type MessageKey } from '../../shared/i18n';
import { isEntryInUseError } from '../safe-file';
import { ChangedFileError } from './kept-packages';
import { LostSettingsError } from './settings-copy';
import { UnfinishedError, UnreadableError } from './version-files';

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Why a step of a change failed, as a sentence for the owner. */
export function causeOf(error: unknown, t: Translate): string {
  if (error instanceof ChangedFileError) {
    return t('own_versions.problem.changed_file', { version: error.message });
  }
  if (error instanceof UnfinishedError) {
    return t('own_versions.stuck.message') + '.';
  }
  if (error instanceof UnreadableError) {
    return t('own_versions.cause.unread', { file: error.file });
  }
  if (error instanceof LostSettingsError) {
    return t('own_versions.cause.lost_settings');
  }
  const { code, path: file, message } = (error ?? {}) as NodeJS.ErrnoException;
  if (code === 'ENOSPC' || code === 'EDQUOT') {
    return t('own_versions.cause.full');
  }
  if (code === undefined) {
    return message ?? String(error);
  }
  return isEntryInUseError(error) && file !== undefined ? t('own_versions.cause.held', { file }) : t('own_versions.cause.other', { message });
}

/** What Drey says at its start when it cannot read its notes of the versions; null for any other error. */
export function unreadNotes(error: unknown): string | null {
  return error instanceof UnreadableError ? `${causeOf(error, (key, params) => i18n.t(key, params))}\n\n${i18n.t('own_versions.problem.resting_text')}` : null;
}
