/**
 * The fields and buttons of a page, for a model that works with it. Each gets a name, and this world keeps which element
 * it is: a page that is gone takes its names along, and none ever comes to mean another element. No frame is entered.
 */
import type { Control, ControlKind } from '../../shared/controls.js';
import { attribute, childrenOf, collapsed, elementAbove, findIn, htmlOf, matches, rootOf, shadowOf, tagOf } from './dom.js';
import { isShown, textBelow } from './words.js';
import { Typed } from './typed.js';

const MOST_CONTROLS = 200;
const MOST_ELEMENTS = 60_000;
const MOST_OPTIONS = 100;
const LABEL = 120;

const EDITABLE = '[contenteditable]:not([contenteditable="false" i])';
const role = (names: string): string => names.split(' ').map((name) => `[role="${name}" i]`).join(', ');
const BUTTON = `button, summary, input[type=submit i], input[type=button i], input[type=reset i], input[type=image i], a[href^="#"], a[href^="javascript:" i], ${role('button tab menuitem option')}`;
const TICK = `input[type=checkbox i], input[type=radio i], ${role('checkbox radio switch')}`;
const DATE = 'input[type=date i], input[type=time i], input[type=month i], input[type=week i], input[type=datetime-local i]';
const TEXT = `input:not([type=hidden i], [type=file i]), textarea, ${EDITABLE}, ${role('textbox searchbox')}`;
const SEARCH = 'input[type=search i], [role=searchbox i], [enterkeyhint=search i], [inputmode=search i], [role=search i] input, search input';
const SEARCH_NAMES = /^(q|s|query|search|suche|suchbegriff|keywords?|term)$/i;
const SECRET_FIELD = 'input[type=password i], [autocomplete*="cc-" i], [autocomplete*="one-time-code" i], [autocomplete*="-password" i]';
const SECRET_WORDS = /card.?(number|holder)|karten.?nummer|credit.?card|kreditkarte|\bcv[cv]\d?\b|\biban\b|security.?code|sicherheits.?code|prüf(ziffer|nummer)|pass.?(word|wort|code|phrase)|kennwort|one.?time|einmal.?code|\b(pin|tan|otp)\b/i;

const read = <T>(protos: readonly { readonly prototype: object }[], name: string): ((of: Element) => T | undefined) => {
  const getters = protos.map(({ prototype }) => [prototype, Object.getOwnPropertyDescriptor(prototype, name)?.get] as const);
  return (of) => getters.find(([proto]) => Object.prototype.isPrototypeOf.call(proto, of))?.[1]?.call(of) as T | undefined;
};
const formOf = read<HTMLFormElement | null>([HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement, HTMLButtonElement], 'form');
const labelsOf = read<NodeList | null>([HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement, HTMLButtonElement], 'labels');
const valueOf = read<string>([HTMLInputElement, HTMLTextAreaElement], 'value');
const checkedOf = read<boolean>([HTMLInputElement], 'checked');
const methodOf = read<string>([HTMLFormElement], 'method');
const typeOf = read<string>([HTMLInputElement, HTMLButtonElement], 'type');
export const optionsOf = (element: Element): readonly HTMLOptionElement[] => [...(read<HTMLCollection>([HTMLSelectElement], 'options')(element) ?? [])] as HTMLOptionElement[];
export const labelOfOption = (option: Element): string => collapsed(attribute(option, 'label') ?? option.textContent ?? '').slice(0, LABEL);

export const isTicked = (element: Element): boolean => checkedOf(element) ?? attribute(element, 'aria-checked') === 'true';
export const textIn = (element: Element): string => valueOf(element) ?? element.textContent ?? '';

export function kindOf(element: Element): ControlKind | null {
  if (matches(element, 'select')) {
    return 'choice';
  }
  if (matches(element, BUTTON)) {
    return 'button';
  }
  if (matches(element, TICK)) {
    return 'tick';
  }
  if (matches(element, DATE)) {
    return 'date';
  }
  if (matches(element, 'input[type=number i], input[type=range i]')) {
    return 'number';
  }
  return !matches(element, TEXT) ? null : isSearch(element) ? 'search' : 'text';
}

function isSearch(element: Element): boolean {
  const plain = !matches(element, 'input') || matches(element, 'input:not([type]), input[type=text i], input[type=search i]');
  return plain && (matches(element, SEARCH) || ['name', 'id'].some((name) => SEARCH_NAMES.test(attribute(element, name) ?? '')));
}

/** The element itself, or, where a page hides its own box, the label that stands for it. */
export function shownPart(element: Element): Element | null {
  return isShown(element) ? element : ([...(labelsOf(element) ?? [])].find((one): one is Element => one instanceof Element && isShown(one)) ?? null);
}

function labelOf(element: Element, kind: ControlKind, typed: Typed): string {
  const words = (one: Element | null): string => (one === null ? '' : textBelow(one, LABEL, typed));
  const named = (attribute(element, 'aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => words(findIn(rootOf(element), `#${CSS.escape(id)}`)[0] ?? null)).join(' ');
  const labels = [...(labelsOf(element) ?? [])].map((one) => (one instanceof Element ? words(one) : '')).join(' ');
  const own = kind === 'button' ? words(element) || (tagOf(element) === 'input' ? (valueOf(element) ?? '') : '') : '';
  const said = [named, attribute(element, 'aria-label'), labels, own, attribute(element, 'placeholder'), attribute(element, 'title'), attribute(element, 'alt'), attribute(element, 'name')];
  return collapsed(said.find((one) => one !== null && collapsed(one) !== '') ?? '').slice(0, LABEL);
}

const isSecret = (element: Element, label: string): boolean =>
  matches(element, SECRET_FIELD) || SECRET_WORDS.test([label, attribute(element, 'name'), attribute(element, 'id'), attribute(element, 'placeholder')].join(' ').replace(/[_-]/g, ' '));

function nowIn(element: Element, kind: ControlKind, secret: boolean): string {
  if (kind === 'button') {
    return '';
  }
  if (kind === 'tick') {
    return isTicked(element) ? 'yes' : 'no';
  }
  const said = kind === 'choice' ? optionsOf(element).filter((option) => matches(option, ':checked')).map(labelOfOption).join(', ') : textIn(element);
  return secret && said !== '' ? '***' : said;
}

function postsBy(element: Element, form: Element | null): boolean {
  if (form === null || !['submit', 'image'].includes(typeOf(element) ?? '')) {
    return false;
  }
  return (attribute(element, 'formmethod') ?? methodOf(form))?.toLowerCase() === 'post';
}

function facts(id: string, element: Element, seen: { readonly typed: Typed; readonly forms: Element[] }): Control | null {
  const kind = kindOf(element);
  if (kind === null || shownPart(element) === null) {
    return null;
  }
  const label = labelOf(element, kind, seen.typed);
  const secret = kind !== 'button' && isSecret(element, label);
  const form = formOf(element) ?? null;
  if (form !== null && !seen.forms.includes(form)) {
    seen.forms.push(form);
  }
  return {
    id,
    kind,
    label,
    now: nowIn(element, kind, secret),
    ...(kind === 'choice' ? { options: optionsOf(element).slice(0, MOST_OPTIONS).map(labelOfOption) } : {}),
    form: form === null ? null : seen.forms.indexOf(form),
    off: matches(element, ':disabled, [aria-disabled="true" i], [readonly]'),
    secret,
    posts: kind === 'button' && postsBy(element, form),
  };
}

/** Every element of the page in its order, those in open shadow roots too. */
function* below(list: HTMLCollection): Generator<Element> {
  for (const element of list) {
    yield element;
    const root = shadowOf(element);
    if (root !== null) {
      yield* below(root.children);
    }
    yield* below(childrenOf(element));
  }
}

const world = globalThis as { dreyControls?: Map<string, Element> };
/** Own only: an element with this id answers to the same name. */
const known = (): Map<string, Element> => (Object.hasOwn(world, 'dreyControls') && world.dreyControls instanceof Map ? world.dreyControls : (world.dreyControls = new Map()));

export function controlOf(id: string): Element | null {
  const element = known().get(id);
  return element !== undefined && element.isConnected ? element : null;
}

/** The page's controls as they are now; a new one is named by the next number from `next`, one that has a name keeps it. */
export function listControls(next: number): readonly Control[] {
  const typed = Typed.of();
  if (typed === null) {
    return [];
  }
  const names = new Map([...known()].map(([id, element]) => [element, id]));
  const seen = { typed, forms: [] };
  const list: Control[] = [];
  let looked = 0;
  for (const element of below(childrenOf(htmlOf()))) {
    looked += 1;
    if (list.length >= MOST_CONTROLS || looked > MOST_ELEMENTS) {
      break;
    }
    const id = names.get(element) ?? `c${next}`;
    const control = facts(id, element, seen);
    if (control === null || (control.kind === 'button' && elementAbove(element) !== null && isInButton(element))) {
      continue;
    }
    if (!names.has(element)) {
      known().set(id, element);
      next += 1;
    }
    list.push(control);
  }
  return list;
}

/** A page often nests one button in another: the outer one is meant. */
function isInButton(element: Element): boolean {
  for (let at = elementAbove(element); at !== null; at = elementAbove(at)) {
    if (kindOf(at) === 'button') {
      return true;
    }
  }
  return false;
}
