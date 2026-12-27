/**
 * What a link says of itself that does more than lead somewhere (ADR-0193), in its words or in its address. Whole words
 * only: "Cancel booking" acts, "Cancellation policy" is a page to read. English and German.
 */
import { plainWords } from '../../shared/plain-text.js';

/** Acts wherever it stands. */
const ANYWHERE = new RegExp(
  `(?<= )(${[
    'delete|remove|erase|discard|trash|destroy|purge|wipe|clear|drop|terminate|cancel|unsubscribe|subscribe|unfollow|unregister|register|sign ?(up|out|off)|log ?(out|off)|opt ?(in|out)',
    'confirm|pay|buy|purchase|check ?out|donate|reserve|redeem|renew|upgrade|downgrade|submit|send|resend|publish|unpublish|approve|reject|decline|accept|agree|consent|revoke|transfer|withdraw|invite|vote',
    'activate|deactivate|enable|disable|reset|restore|undo|disconnect|unlink|uninstall|place (my |your |the |an )?order|(book|order|apply|start|stop) now',
    'löschen|lösche|loeschen|entfernen|verwerfen|leeren|stornieren|storno|kündigen|kuendigen|abbestellen|abmelden|auslogg?en|abonnieren|anmelden|registrieren|beitreten|austreten|verlassen',
    'bestätigen|bestaetigen|bezahlen|jetzt zahlen|kaufen|buchen|bestellen|reservieren|mieten|spenden|kostenpflichtig|zahlungspflichtig|einlösen|einloesen|verlängern|verlaengern',
    'senden|absenden|versenden|abschicken|verschicken|veröffentlichen|veroeffentlichen|freigeben|genehmigen|ablehnen|annehmen|akzeptieren|zustimmen|einwilligen|widerrufen|widersprechen|überweisen|ueberweisen',
    'aktivieren|deaktivieren|zurücksetzen|zuruecksetzen|rückgängig|rueckgaengig|sperren|blockieren|einschalten|ausschalten|abschalten|beenden|auflösen|aufloesen',
  ].join('|')})(?= )`,
);
const OBJECT = '(now|all|it|this|that|these|the|a|an|my|your|me|us|group|team|channel|project|user|member|account|ticket|issue|order|case|item|page|post|message|list|to|seat|room|table|trip|flight|ferry)';
/** Acts where it is all that is said, as a label or a part of the address, or where it is said of something. */
const AS_ORDER = 'book|order|rent|place|leave|join|close|block|unblock|mute|unmute|follow|like|share|report|archive|unarchive|save|add|apply|start|stop|finish|merge|post';
const ALONE = new RegExp(`^(${AS_ORDER}|yes|no|ok|on|off|done|do|run|ja|nein|teilen|melden|folgen|speichern|archivieren|hinzufügen|hinzufuegen|schließen|schliessen|zahlen|start(en)?|stopp(en)?)$`);
const OF_SOMETHING = new RegExp(`^(${AS_ORDER}) ${OBJECT}( |$)`);

const said = (text: string): string => plainWords(text.replace(/[^\p{L}\p{M}\p{N}\p{Cf}]+/gu, ' ')).trim();
/** Words that run together, `deleteItem`, are taken apart. */
const apart = (text: string): string => text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
const actsAnywhere = (text: string): boolean => [text, apart(text)].some((one) => ANYWHERE.test(` ${said(one)} `));

/** So much of a label is taken from the page. */
const LABEL = 500;

/** Of one that is cut nobody knows the rest. */
export const labelActs = (label: string): boolean => label.length > LABEL || actsAnywhere(label) || [label, apart(label)].some((one) => ALONE.test(said(one)) || OF_SOMETHING.test(said(one)));

/** An address can be written in several ways that lead to the same. */
function readable(address: string): string {
  const { pathname, search, hash } = new URL(address);
  let text = `${pathname}${search}${hash}`;
  for (let left = 3; left > 0; left -= 1) {
    try {
      text = decodeURIComponent(text);
    } catch {
      return text;
    }
  }
  return text;
}

export function addressActs(address: string): boolean {
  const text = readable(address);
  const [path = '', ...behind] = text.split(/[?#]/);
  // `/order/5` is a page to look at, `/trip/5/order` is not; `order=asc` sorts, `do=order` orders.
  const last = path.split('/').filter((one) => one !== '').at(-1) ?? '';
  return actsAnywhere(text) || [last, ...behind.join('&').split('&').map((one) => one.slice(one.indexOf('=') + 1))].some(labelActs);
}
