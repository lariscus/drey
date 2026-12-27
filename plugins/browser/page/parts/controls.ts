/**
 * The fields and buttons of a page, for a model that works with it. Each gets a name, and this world keeps which element
 * it is: a page that is gone takes its names along, and none ever comes to mean another element. No frame is entered.
 */
import type { Control, ControlKind, LinksAs, Listed, PageLink } from '../../shared/controls.js';
import { visible } from '../../shared/plain-text.js';
import { BesidesOf } from './besides.js';
import { attribute, childrenOf, collapsed, elementAbove, findIn, htmlOf, matches, rootOf, shadowOf, tagOf } from './dom.js';
import { isShown, textBelow } from './words.js';
import { withLines } from './same-words.js';
import { isSecret } from './secret.js';
import { hearTyping, isWritten } from './written.js';
import { Typed } from './typed.js';

const MOST_CONTROLS = 200;
const MOST_LINKS = 200;
const MOST_OPTIONS = 1000;
/** What is longer is never shown to him cut: it is not used then. */
const LABEL = 500;

const EDITABLE = '[contenteditable]:not([contenteditable="false" i])';
const role = (names: string): string => names.split(' ').map((name) => `[role="${name}" i]`).join(', ');
const BUTTON = `button, summary, input[type=submit i], input[type=button i], input[type=reset i], input[type=image i], a[href^="#"], a[href^="javascript:" i], ${role('button tab menuitem option')}`;
const TICK = `input[type=checkbox i], input[type=radio i], ${role('checkbox radio switch')}`;
const DATE = 'input[type=date i], input[type=time i], input[type=month i], input[type=week i], input[type=datetime-local i]';
const TEXT = `input:not([type=hidden i], [type=file i]), textarea, ${EDITABLE}, ${role('textbox searchbox')}`;
const SEARCH = 'input[type=search i], [role=searchbox i], [enterkeyhint=search i], [inputmode=search i], [role=search i] input, search input';
const SEARCH_NAMES = /^(q|s|query|search|suche|suchbegriff|keywords?|term)$/i;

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
const cut = (text: string): string => (text.length > LABEL ? `${text.slice(0, LABEL)} …` : text);
export const labelOfOption = (option: Element): string => cut(visible(attribute(option, 'label') ?? option.textContent ?? ''));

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

interface Said {
  readonly label: string;
  /** What a button shows, where that is not its label. */
  readonly shown?: string;
  /** Longer than what is told of it. */
  readonly long: boolean;
  /** All it calls itself, also where the label is something else. */
  readonly all: string;
}

/** A button by the name it gives itself, a field by the label a person sees first. */
function wordsOf(element: Element, kind: ControlKind | null, typed: Typed): Said {
  const words = (one: Element | null): string => (one === null ? '' : textBelow(one, LABEL + 1, typed));
  const named = (attribute(element, 'aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => words(findIn(rootOf(element), `#${CSS.escape(id)}`)[0] ?? null)).join(' ');
  const labels = [...(labelsOf(element) ?? [])].map((one) => (one instanceof Element ? words(one) : '')).join(' ');
  const own = kind === 'button' ? words(element) || (tagOf(element) === 'input' ? (valueOf(element) ?? '') : '') : '';
  const [labelled, title, placeholder, alt, name] = ['aria-label', 'title', 'placeholder', 'alt', 'name'].map((one) => attribute(element, one) ?? '');
  const said = (kind === 'button' ? [named, labelled, labels, own, title, alt, name] : [labels, named, labelled, placeholder, title, name]).map((one) => visible(one ?? ''));
  const label = cut(said.find((one) => one !== '') ?? '');
  const shown = cut(visible(own));
  const long = [named, labels, own].some((one) => one.length > LABEL) || label.length > LABEL;
  return { label, ...(shown === '' || shown === label ? {} : { shown }), long, all: said.join(' ') };
}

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

/** Where a form goes: the origin, or the scheme of an address that has none. */
function targetOf(address: string): string {
  const url = URL.canParse(address, document.baseURI) ? new URL(address === '' ? document.URL : address, document.baseURI) : null;
  return url === null ? address : url.origin === 'null' ? url.protocol : url.origin;
}

const goesOut = (form: Element): { readonly to: string; readonly posts: boolean } => ({ to: targetOf(attribute(form, 'action') ?? ''), posts: methodOf(form)?.toLowerCase() === 'post' });

/** What a press on it does with its form. */
function sends(element: Element, form: Element | null): { readonly posts: boolean; readonly to?: string } {
  if (form === null || !['submit', 'image'].includes(typeOf(element) ?? '')) {
    return { posts: false };
  }
  return { posts: (attribute(element, 'formmethod') ?? methodOf(form))?.toLowerCase() === 'post', to: targetOf(attribute(element, 'formaction') ?? attribute(form, 'action') ?? '') };
}

interface Seen {
  readonly typed: Typed;
  readonly forms: Element[];
  readonly besides: BesidesOf;
}

function formIn(seen: Seen, element: Element): number | null {
  const form = formOf(element) ?? null;
  if (form !== null && !seen.forms.includes(form)) {
    seen.forms.push(form);
  }
  return form === null ? null : seen.forms.indexOf(form);
}

function facts(id: string, element: Element, seen: Seen, pressable: boolean): Control | null {
  const kind = kindOf(element) ?? (pressable ? 'button' : null);
  const drawn = kind !== null && shownPart(element) !== null;
  if (!drawn && (kind === null || kind === 'button') && !BesidesOf.isOne(element)) {
    return null;
  }
  const { label, shown, long, all } = wordsOf(element, kind, seen.typed);
  const secret = kind !== 'button' && isSecret(element, all);
  const form = formIn(seen, element);
  if (kind === null || !drawn) {
    if (form !== null) {
      seen.besides.add({ element, form, kind, label, now: nowIn(element, kind ?? 'text', secret && kind !== null) }); // of a hidden value he reads what it is
    }
    return null;
  }
  const now = nowIn(element, kind, secret);
  const group = matches(element, 'input[type=radio i]') ? attribute(element, 'name') : null;
  const names = kind === 'button' ? [] : ['name', 'id'].flatMap((one) => attribute(element, one) || []);
  return {
    id,
    kind,
    label,
    ...(names.length === 0 ? {} : { names }),
    ...(shown === undefined ? {} : { shown }),
    now,
    ...(kind !== 'button' && isWritten(element, textIn(element)) ? { touched: true as const } : {}),
    ...(long || (kind === 'choice' && now.length > LABEL) ? { long: true as const } : {}),
    ...(kind === 'choice' ? { options: optionsOf(element).slice(0, MOST_OPTIONS).map(labelOfOption) } : {}),
    ...(group === null ? {} : { group }),
    ...(kind === 'text' && !matches(element, 'input') ? { lines: true as const } : {}),
    form,
    off: matches(element, ':disabled, [aria-disabled="true" i], [readonly]'),
    secret,
    ...(kind === 'button' ? sends(element, formOf(element) ?? null) : { posts: false }),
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

/** Where a link leads on this site; 'here' for one that only a script of the page gives a meaning; null: none, or to elsewhere. */
function leadsTo(element: Element): string | null {
  const href = matches(element, 'a[href], area[href]') && kindOf(element) === null ? attribute(element, 'href') : null;
  if (href === null || !URL.canParse(href, document.baseURI)) {
    return null;
  }
  const url = new URL(href, document.baseURI);
  if (url.protocol === 'javascript:' || (href.includes('#') && url.href.split('#')[0] === location.href.split('#')[0])) {
    return 'here';
  }
  return url.origin === location.origin && url.username === '' && url.password === '' ? url.href : null;
}

/** The page's controls as they are now; a new one is named by the next number from `next`, one that has a name keeps it. */
export function listControls(next: number, linksAs?: LinksAs): Listed {
  hearTyping(textIn);
  const typed = Typed.of();
  if (typed === null) {
    return { controls: [], besides: [], cut: [] };
  }
  const names = new Map([...known()].map(([id, element]) => [element, id]));
  const seen: Seen = { typed, forms: [], besides: new BesidesOf() };
  const controls: Control[] = [];
  const links: PageLink[] = [];
  const listed = new Set<string>();
  const name = (id: string, element: Element): void => {
    if (!names.has(element)) {
      known().set(id, element);
      next += 1;
    }
  };
  const left = new Set<number | null>();
  for (const element of below(childrenOf(htmlOf()))) {
    const id = names.get(element) ?? `c${next}`;
    const leads = linksAs === undefined ? null : leadsTo(element);
    if (leads !== null && leads !== 'here' && linksAs === 'opened') {
      // Of an address that is listed every link is: one of them may say what the others do not.
      if ((links.length < MOST_LINKS || listed.has(leads)) && shownPart(element) !== null) {
        listed.add(leads);
        links.push({ id, label: wordsOf(element, 'button', typed).label, address: leads });
        name(id, element);
      }
      continue;
    }
    const control = facts(id, element, seen, leads !== null);
    if (control === null || (control.kind === 'button' && elementAbove(element) !== null && isInButton(element))) {
      continue;
    }
    if (controls.length >= MOST_CONTROLS) {
      if (control.kind !== 'button') {
        left.add(control.form);
      }
      continue;
    }
    name(id, element);
    controls.push(control);
  }
  return { controls: withLines(controls, controlOf, typed), besides: seen.besides.all(seen.forms.map(goesOut)), cut: [...left], ...(linksAs === 'opened' ? { links } : {}) };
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
