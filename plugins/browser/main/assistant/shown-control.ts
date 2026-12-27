/**
 * What a model hears of a field. What stands in one can be the owner's: a key on a page of settings, his address. So of
 * a tab he released only a choice, a date and a short number are told, and a text that he or the Assistant filled in
 * while it was released; of every other field, only that something stands in it. An app on this computer that he
 * released with everything is his to try out, so its texts are told. What looks like a secret never is.
 */
import type { PageControl } from '../../../../shared/plugin-api/web-tabs.js';
import type { Control } from '../../shared/controls.js';

const NUMBER_SHORT = /^-?\d{1,4}([.,]\d{1,2})?$/;
const CARD = /(?<!\d)\d(?:[ .-]?\d){12,18}(?!\d)/;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}\b/i;
/** Long and without a gap, with letters and digits: nobody writes that himself. */
const KEY = /(?=[^\s]*\d)(?=[^\s]*[a-z])[^\s]{16,}/i;

/** Whatever the field calls itself. */
export const looksSecret = (value: string): boolean => [CARD, IBAN, KEY].some((one) => one.test(value));

/** Whose page it is: a tab of the Assistant's, one the owner released, or an app on this computer he released with everything. */
export type PageOf = 'theirs' | 'released' | 'app';

function isTold({ kind, now, secret, touched }: Control, of: PageOf): boolean {
  if (kind === 'button' || secret) {
    return false;
  }
  if (of === 'theirs') {
    return kind !== 'text' && kind !== 'search';
  }
  if (now === '' || kind === 'tick' || kind === 'date') {
    return true;
  }
  return (of === 'app' || kind === 'choice' || touched === true || (kind === 'number' && NUMBER_SHORT.test(now))) && !looksSecret(now);
}

export function shownControl(control: Control, of: PageOf): PageControl {
  const { id, kind, label, row, now, options, off, secret } = control;
  const told = isTold(control, of);
  return {
    id,
    kind,
    label: row === undefined ? label : `${label}, ${row}`,
    ...(told ? { now } : {}),
    ...(of !== 'theirs' && !told && now !== '' ? { filled: true as const } : {}),
    ...(options === undefined || secret ? {} : { options: options.filter((one) => !looksSecret(one)) }),
    ...(off || secret ? { off: true as const } : {}),
  };
}
