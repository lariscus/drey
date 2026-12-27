/**
 * What of a page the Assistant may use (ADR-0189), judged from the page itself and never from what the model says about
 * it. Nothing is typed into a field for a password, a code or a payment. A search form is one that only asks: its fields
 * are dates, numbers, choices and search words, it is not posted, and its button says so. Anything unclear is none.
 */
import type { PageSend, WebTabUse } from '../../../../shared/plugin-api/web-tabs.js';
import type { Control } from '../../shared/controls.js';

export type UseFault = 'no-control' | 'off' | 'secret' | 'no-field' | 'no-button' | 'nothing';

/** What one call would do: the controls it names, and all that stands in the same form. */
export interface UsePlan {
  readonly fill: readonly { readonly control: Control; readonly value: string }[];
  readonly press: Control | null;
  readonly form: readonly Control[];
}

const SEARCHES = /\b(search|find|show|filter|apply|update|refresh|go|suchen?|finden|anzeigen|zeigen|filtern|anwenden|aktualisieren|los|rechercher|chercher|afficher|buscar|mostrar|cerca|mostra|zoek(en)?|toon)\b/i;
const PAGES = /^(\d{1,4}|(next|previous) page|(show|load|see) more|more results|nächste seite|vorherige seite|(mehr|weitere)( ergebnisse)? (anzeigen|laden)|weitere ergebnisse)$/i;
/** One of these and the button does more than ask, whatever else it says. */
const DOES =
  /book|buy|order|reserv|pay|purchas|checkout|cart|basket|send|submit|sign|log.?in|log.?on|regist|subscri|join|delet|remov|cancel|accept|agree|allow|confirm|save|post|publish|shar|upload|download|install|transfer|donat|apply (now|for)|buch|kauf|bestell|zahl|warenkorb|kasse|send|schick|anmeld|einlogg|registr|abonn|beitret|lösch|entfern|storn|kündig|akzept|zustimm|erlaub|bestätig|speicher|veröffent|teil|hochlad|herunterlad|überweis|spend|bewerb/i;
const ASKING: ReadonlySet<Control['kind']> = new Set(['date', 'number', 'choice', 'search', 'tick', 'button']);

/** The plan of a call, or why there is none. */
export function planOf({ fill, press }: Pick<WebTabUse, 'fill' | 'press'>, controls: readonly Control[]): UsePlan | { readonly fault: UseFault; readonly control: string } {
  const byId = new Map(controls.map((control) => [control.id, control]));
  for (const id of [...fill.map(({ control }) => control), ...(press === null ? [] : [press])]) {
    const control = byId.get(id);
    if (control === undefined || control.off || control.secret || (control.kind === 'button') !== (id === press)) {
      const fault = control === undefined ? 'no-control' : control.off ? 'off' : control.secret ? 'secret' : id === press ? 'no-button' : 'no-field';
      return { fault, control: id };
    }
  }
  if (fill.length === 0 && press === null) {
    return { fault: 'nothing', control: '' };
  }
  const button = press === null ? null : byId.get(press)!;
  const values = fill.map(({ control, value }) => ({ control: byId.get(control)!, value }));
  return { fill: values, press: button, form: formOf([...values.map(({ control }) => control), ...(button === null ? [] : [button])], controls) };
}

/** All fields of the forms these stand in. Of fields without a form only those that hold something: nobody can say what belongs together there. */
function formOf(named: readonly Control[], controls: readonly Control[]): readonly Control[] {
  const forms = new Set(named.map(({ form }) => form));
  return controls.filter((control) => control.kind !== 'button' && (named.includes(control) || (forms.has(control.form) && (control.form !== null || (control.now !== '' && control.kind !== 'tick')))));
}

const SHORT = 4;

/** Whether it may go out unasked, where the owner allowed that for searches. `own`: whether he wrote these words himself. */
export function isSearch({ fill, press, form }: UsePlan, own: (text: string) => boolean): boolean {
  if (press !== null && (press.posts || DOES.test(press.label))) {
    return false;
  }
  if (press !== null && form.length === 0 && fill.length === 0) {
    return PAGES.test(press.label);
  }
  const asks = form.every(({ kind, secret }) => ASKING.has(kind) && !secret) && form.some(({ kind }) => kind !== 'tick');
  // A long number could be one of his: an account, a card.
  const isPlain = (kind: Control['kind'], value: string): boolean => (kind === 'number' ? value.length <= SHORT : kind !== 'search') || own(value);
  return asks && fill.every(({ control, value }) => isPlain(control.kind, value)) && (press === null || (press.form === form[0]?.form && SEARCHES.test(press.label)));
}

const VALUE = 2000;
const cut = (text: string): string => (text.length > VALUE ? `${text.slice(0, VALUE)} …` : text);

/** What the card shows him: every field of the form with what it would hold, and the button. */
export function sendOf({ fill, press, form }: UsePlan): PageSend {
  const typed = new Map(fill.map(({ control, value }) => [control.id, value]));
  return {
    fields: form.map(({ id, label, now }) => ({ label, value: typed.has(id) ? typed.get(id)! : cut(now), typed: typed.has(id) })),
    button: press?.label ?? null,
  };
}

/** The same page still: what he was asked about is what is there. Names of controls hold for one page only. */
export const isSame = (one: UsePlan, other: UsePlan): boolean => JSON.stringify(one) === JSON.stringify(other);
