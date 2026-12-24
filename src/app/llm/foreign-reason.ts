import { visibleLine } from '../../../shared/visible-text';
import type { I18nService } from '../i18n';

/** The sources the question names; a conversation may have read more. */
const NAMED = 3;

/** Why he is asked after text from others was read (ADR-0152), with where it came from; null when nothing was. */
export function foreignReason(i18n: Pick<I18nService, 't'>, sources: readonly string[] | undefined): string | null {
  if (sources === undefined || sources.length === 0) {
    return null;
  }
  return i18n.t('confirm.foreign_read', { sources: visibleLine(sources.slice(0, NAMED).join(', ')), more: Math.max(0, sources.length - NAMED) });
}
