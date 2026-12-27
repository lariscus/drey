/** Whether a field is his alone (ADR-0189): a password, a code, a payment detail. Told by its kind and by all it calls itself. */
import { plainWords } from '../../shared/plain-text.js';
import { attribute, matches } from './dom.js';

const FIELD = 'input[type=password i], [autocomplete*="cc-" i], [autocomplete*="one-time-code" i], [autocomplete*="-password" i]';
const CODE = /(security|verification|verify|confirmation|access|auth\w*|activation|sms|log ?in|sign ?in|one ?time|einmal|sicherheits?|bestätigungs?|zugangs|freischalt|verifizierungs?|aktivierungs?|prüf|anmelde) ?-?(code|number|nummer|ziffer|pin|key|schlüssel)|\bcode (from|aus|von)\b|\b2 ?fa\b|\bmfa\b|two ?-?factor|zwei ?-?faktor|geheim(zahl|nummer|code)|\b(pin|tan|t?otp)\b/;
const PASSWORD = /pass ?(word|wort|code|phrase|key)|kennwort|mot de passe|contraseña|wachtwoord|senha/;
const CARD = /card ?(number|holder|no\b|nr\b)|name on (the )?card|karten ?(nummer|nr\b|inhaber)|(credit|debit) ?card|kredit ?karte|\bcv[cv]\d?\b|expir(y|es|ation)|valid (until|thru|through)|gültig bis|(ablauf|verfalls) ?datum/;
const ACCOUNT = /\biban\b|\bbic\b|\bswift\b|sort ?code|routing ?(number|no\b)|account ?(number|no\b|nr\b)|konto ?(nummer|nr\b)|bankleitzahl|\bblz\b|social security|\bssn\b|(sozial)?versicherungs ?nummer|tax ?(id|number)|steuer ?(id|nummer)/;

/** `said`: its labels, as they are read. */
export function isSecret(element: Element, said: string): boolean {
  const names = ['name', 'id', 'placeholder', 'title', 'aria-label'].map((name) => (attribute(element, name) ?? '').replace(/([a-z])([A-Z])/g, '$1 $2'));
  const words = plainWords([said, ...names].join(' ').replace(/[_.\-–]+/g, ' '));
  return matches(element, FIELD) || [CODE, PASSWORD, CARD, ACCOUNT].some((one) => one.test(words));
}
