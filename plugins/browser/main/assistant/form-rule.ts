/**
 * What of a page the Assistant may use (ADR-0189), judged from the page itself and never from what the model says about
 * it. Nothing is typed into a field for a password, a code or a payment, and nothing is done that the card cannot show
 * in full. A search form is one that is certainly a search: whatever is not known to be one is asked about.
 */
import type { PageBeside, PageFault, PageSend, UnaskedSearches, WebTabUse } from '../../../../shared/plugin-api/web-tabs.js';
import type { Beside, Besides, Control, Listed } from '../../shared/controls.js';
import { isAllSeen, seenLines, visible } from '../../shared/plain-text.js';
import { asksForHim, isNumberOfHis, isPageButton, isSearchButton } from './search-words.js';

export interface UsePlan {
  /** A choice is named as the page names it. */
  readonly fill: readonly { readonly control: Control; readonly value: string }[];
  readonly press: Control | null;
  readonly form: readonly Control[];
  readonly besides: readonly Besides[];
}
export interface NoPlan {
  readonly fault: PageFault;
  readonly control: string;
}

/** More than this nobody reads on a card. */
const FORM_MOST = 20_000;

/** The plan of a call, or why there is none. */
export function planOf({ fill, press }: Pick<WebTabUse, 'fill' | 'press'>, listed: Listed): UsePlan | NoPlan {
  const byId = new Map(listed.controls.map((control) => [control.id, control]));
  const values: { control: Control; value: string }[] = [];
  for (const { control: id, value } of fill) {
    const control = byId.get(id);
    const fault = control === undefined ? 'no-control' : (faultOf(control, false) ?? (values.some((one) => isSamePlace(one.control, control)) ? 'twice' : null));
    const fits = fault ?? valueFor(control!, value);
    if (typeof fits === 'string') {
      return { fault: fits, control: id };
    }
    values.push({ control: control!, value: fits.value });
  }
  const button = press === null ? null : (byId.get(press) ?? null);
  const fault = press === null ? null : button === null ? 'no-control' : faultOf(button, true);
  if (fault !== null) {
    return { fault, control: press! };
  }
  if (values.length === 0 && button === null) {
    return { fault: 'nothing', control: '' };
  }
  const named = [...values.map(({ control }) => control), ...(button === null ? [] : [button])];
  const plan: UsePlan = { fill: values, press: button, ...formOf(named, listed) };
  return canBeShown(plan, listed) ? plan : { fault: 'too-long', control: '' };
}

const faultOf = (control: Control, asButton: boolean): PageFault | null =>
  control.off ? 'off' : control.secret ? 'secret' : (control.kind === 'button') === asButton ? null : asButton ? 'no-button' : 'no-field';

/** The same field, or two of which only one can be on. */
const isSamePlace = (one: Control, other: Control): boolean => one.id === other.id || isOfOneGroup(one, other);
const isOfOneGroup = (one: Control, other: Control): boolean => one.group !== undefined && one.group === other.group && one.form === other.form;

function valueFor(control: Control, value: string): PageFault | { readonly value: string } {
  if (!isAllSeen(value, control.lines === true)) {
    return 'unseen';
  }
  if (control.kind === 'tick') {
    // One of several choices goes off only when another goes on.
    return value === 'yes' || (value === 'no' && control.group === undefined) ? { value } : 'bad-value';
  }
  if (control.kind === 'choice') {
    const fits = (control.options ?? []).filter((option) => option.toLowerCase() === visible(value).toLowerCase());
    return fits.length === 1 ? { value: fits[0]! } : 'no-option';
  }
  // What stands behind the last word of a line nobody sees.
  return { value: value.split('\n').map((line) => line.trimEnd()).join('\n').trimEnd() };
}

/** All of the forms these stand in. Of fields without a form only those that hold something: nobody can say what belongs together there. */
function formOf(named: readonly Control[], { controls, besides }: Listed): Pick<UsePlan, 'form' | 'besides'> {
  const forms = new Set(named.map(({ form }) => form));
  const isIn = (control: Control): boolean => forms.has(control.form) && (control.form !== null || (control.now !== '' && control.kind !== 'tick'));
  return { form: controls.filter((control) => control.kind !== 'button' && (named.includes(control) || isIn(control))), besides: besides.filter(({ form }) => forms.has(form)) };
}

function canBeShown({ fill, press, form, besides }: UsePlan, { cut }: Listed): boolean {
  const all = press === null ? form : [...form, press];
  const texts = [...all.flatMap(({ label, now }) => [label, now]), ...fill.map(({ value }) => value), ...besides.flatMap(({ items }) => items.filter(({ mark }) => !mark).flatMap(({ label, value }) => [label, value]))];
  return all.every(({ form: of, long }) => long !== true && !cut.includes(of)) && texts.reduce((sum, text) => sum + text.length, 0) <= FORM_MOST;
}

/** What each field holds once all is filled in; of a group only the chosen one is on. */
function wantedIn({ fill, form }: UsePlan): ReadonlyMap<string, string> {
  const wanted = new Map(fill.map(({ control, value }) => [control.id, value]));
  for (const control of form) {
    if (!wanted.has(control.id) && control.now === 'yes' && fill.some((one) => isOfOneGroup(one.control, control))) {
      wanted.set(control.id, 'no');
    }
  }
  return wanted;
}

const FIELDS_MOST = 8;
const SHORT = 4;
const DATE = /^[\dT:W-]{4,16}$/;

/** Whether it may go out unasked, where the owner allowed that for searches; `site`: the origin of the page. */
export function isSearch({ fill, press, form, besides }: UsePlan, { own }: Pick<UnaskedSearches, 'own'>, site: string): boolean {
  if (press !== null && (press.posts || press.shown !== undefined || (press.to !== undefined && press.to !== site))) {
    return false;
  }
  if (besides.some(({ to, posts, items }) => posts || to !== site || items.some(({ kind, changed }) => kind !== 'hidden' || changed))) {
    return false;
  }
  if (press !== null && form.length === 0 && fill.length === 0) {
    return isPageButton(press.label);
  }
  // Words he wrote himself go into one field only: many fields could put them in any order.
  const isFree = ({ control: { kind }, value }: UsePlan['fill'][number]): boolean => kind === 'search' || (kind === 'number' && value.length > SHORT);
  const isPlain = ({ control: { kind, label }, value }: UsePlan['fill'][number]): boolean => {
    if (label === '' || asksForHim(label)) {
      return false;
    }
    // A long number could be one of his: an account, a card.
    return kind === 'date' ? DATE.test(value) : kind === 'choice' ? !asksForHim(value) : kind === 'number' ? !isNumberOfHis(label) && ((/^\d+$/.test(value) && value.length <= SHORT) || own(value)) : kind === 'search' && own(value);
  };
  const asks = form.every(({ kind, secret, label, now }) => kind !== 'text' && !secret && !(kind === 'tick' && now === 'yes' && asksForHim(label))) && form.some(({ kind }) => kind !== 'tick');
  return asks && fill.length <= FIELDS_MOST && fill.filter(isFree).length <= 1 && fill.every(isPlain) && (press === null || (press.form === form[0]?.form && isSearchButton(press.label)));
}

/** Where a form goes, as he reads it. What a page's own script does is no address. */
const placeOf = (to: string): string => to.replace(/^https:\/\//, '');

const MARK_MOST = 100;
/** An empty hidden value says nothing, but it can be filled later. */
const isEmpty = ({ kind, value, changed }: Beside): boolean => kind === 'hidden' && value === '' && !changed;
/** What he would mind most stands first. */
const ORDER: readonly Beside['kind'][] = ['tick', 'file', 'field', 'hidden'];
const besideOf = ({ kind, label, value, mark }: Beside): PageBeside => ({
  label: visible(label),
  value: mark && value.length > MARK_MOST ? `${value.slice(0, MARK_MOST)} …` : seenLines(value),
  ...(kind === 'tick' ? { ticked: true as const } : {}),
  ...(mark ? { mark: true as const } : {}),
});

/** A button as he sees it, and the line it stands in where others are called the same. */
export const buttonName = ({ label, shown, row }: Control): string => (row === undefined ? (shown ?? label) : `${shown ?? label}, ${visible(row)}`);

/** What the card shows him: all the form sends, with what it would hold, and the button. */
export function sendOf(plan: UsePlan, site: string): PageSend {
  const { press, form, besides } = plan;
  const wanted = wantedIn(plan);
  const also = ORDER.flatMap((kind) => besides.flatMap(({ items }) => items.filter((one) => one.kind === kind && !isEmpty(one)).map(besideOf)));
  // Without a button of its own a form still has an address, which a script or the Enter key can use.
  const targets = press?.to === undefined ? besides.map(({ to }) => to) : [press.to];
  const to = [...new Set(targets)].filter((one) => one !== site && one !== 'javascript:').map(placeOf);
  return {
    fields: form.map(({ id, label, now }) => {
      const value = wanted.get(id);
      return value === undefined || (value === '' && now === '') ? { label, value: seenLines(now), typed: false } : { label, value, typed: true };
    }),
    button: press === null ? null : buttonName(press),
    ...(press?.shown === undefined ? {} : { buttonName: press.label }),
    ...(to.length === 0 ? {} : { to: to.join(', ') }),
    ...(also.length === 0 ? {} : { also }),
  };
}

/** The same page still: what he was asked about is what is there. Names of controls hold for one page only. */
export const isSame = (one: UsePlan, other: UsePlan): boolean => JSON.stringify(one) === JSON.stringify(other);

/** The same field or button, whatever stands in it and whatever it offers by now. */
const bare = (control: Control): string => JSON.stringify({ ...control, now: '', options: [], touched: undefined });
export const isStill = (control: Control, { controls }: Listed): boolean => controls.some((one) => one.id === control.id && bare(one) === bare(control));

const letters = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Whether a hidden value and a field are called the same, such as `adults_value` and "Adults". */
function isNamedLike(hidden: string, { label, names = [] }: Control): boolean {
  const name = letters(hidden);
  return [label, ...names].map(letters).some((one) => one.length >= 3 && name.length >= 3 && (name.includes(one) || one.includes(name)));
}

/** Whether a hidden value only follows the one field it is named after, and was a copy of it, or empty, when he was asked. */
function isCopy(before: Beside, value: string, plan: UsePlan, form: number): boolean {
  const wanted = wantedIn(plan);
  const fields = plan.form.filter((field) => field.form === form && isNamedLike(before.id.replace(/ \d+$/, ''), field));
  return before.kind === 'hidden' && fields.length === 1 && (before.value === '' || fields[0]!.now === before.value) && wanted.get(fields[0]!.id) === value;
}

/** What goes along unseen is what he read; only a mark may have become another mark. */
function isSameBeside(plan: UsePlan, before: Besides, now: Besides | undefined): boolean {
  return (
    now !== undefined && now.to === before.to && now.posts === before.posts && now.items.length === before.items.length &&
    before.items.every((one) => {
      const other = now.items.find(({ id }) => id === one.id);
      return other !== undefined && other.kind === one.kind && other.label === one.label && (other.value === one.value || (one.mark && other.mark) || isCopy(one, other.value, plan, before.form));
    })
  );
}

/** Right before the press: the form holds and sends what was decided, and nothing came to it. */
export function isFilled(plan: UsePlan, now: UsePlan): boolean {
  const wanted = wantedIn(plan);
  const holds = (control: Control): boolean => {
    const before = plan.form.find(({ id }) => id === control.id);
    return before !== undefined && bare(before) === bare(control) && visible(control.now) === visible(wanted.get(control.id) ?? before.now);
  };
  // What is filled in can change the line too, such as a sum.
  const button = ({ press }: UsePlan): string => JSON.stringify(plan.fill.length === 0 || press === null ? press : { ...press, row: undefined });
  return (
    button(plan) === button(now) && plan.form.length === now.form.length && now.form.every(holds) &&
    plan.besides.length === now.besides.length && plan.besides.every((one) => isSameBeside(plan, one, now.besides.find(({ form }) => form === one.form)))
  );
}
