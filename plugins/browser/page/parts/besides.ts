/**
 * What a form sends besides the fields a person sees (ADR-0189): boxes and choices that are not drawn, files, and hidden
 * values. Of the last, what says something to a person is told as it is; the page's own marks are only counted.
 */
import type { Beside, Besides, ControlKind } from '../../shared/controls.js';
import { visible } from '../../shared/plain-text.js';
import { attribute, matches } from './dom.js';

const FILE = 'input[type=file i]';
const HIDDEN = 'input[type=hidden i]';
/** Names of what a page tells itself with. */
const MARK = /(^|[_\-.])(id|token|key|hash|nonce|csrf|ts|time|timestamp|version)$|(Id|Token|Key)$/;

/** Words, an address, a short number: what a person can read. The rest is a mark of the page. */
const saysSomething = (name: string, value: string): boolean =>
  /[\s@]/.test(value) ||
  /^\p{Lu}*\p{Ll}*([._-]\p{Lu}*\p{Ll}*)*$/u.test(value) ||
  /\p{L}{3,}[^\p{L}\p{N}\-_/+=.]+\p{L}{3,}/u.test(value) ||
  (/^\d{1,9}([.,]\d{1,2})?$/.test(value) && !MARK.test(name));

/** What stood in a hidden value when this page was first looked at; it is kept in the isolated world. */
const world = globalThis as { dreyHidden?: { first: boolean; readonly was: WeakMap<Element, string> } };
if (!Object.hasOwn(world, 'dreyHidden')) {
  world.dreyHidden = { first: true, was: new WeakMap() };
}

export interface Held {
  readonly element: Element;
  readonly form: number;
  readonly kind: ControlKind | null;
  readonly label: string;
  readonly now: string;
}

export class BesidesOf {
  private readonly forms = new Map<number, { named: Beside[]; hidden: number; hiddenChanged: number }>();
  private readonly hidden: { readonly form: number; readonly name: string; readonly value: string; readonly changed: boolean }[] = [];

  static isOne(element: Element): boolean {
    return matches(element, `${FILE}, ${HIDDEN}`);
  }

  /** One that sends something and cannot be seen, or a file. */
  add({ element, form, kind, label, now }: Held): void {
    const name = attribute(element, 'name') ?? '';
    if (name === '' || matches(element, ':disabled')) {
      return; // no browser sends it
    }
    if (matches(element, HIDDEN)) {
      this.addHidden(element, form, name, now);
    } else if (matches(element, FILE)) {
      this.name(form, { kind: 'file', label, value: now.replace(/^.*[\\/]/, ''), changed: false }, now !== '');
    } else {
      this.name(form, { kind: kind === 'tick' ? 'tick' : 'field', label, value: kind === 'tick' ? '' : now, changed: false }, kind === 'tick' ? now === 'yes' : now !== '');
    }
  }

  /** `shown`: what stands in the drawn fields of a form; a hidden copy of one says nothing new. */
  all(shown: (form: number) => ReadonlySet<string>): readonly Besides[] {
    for (const { form, name, value, changed } of this.hidden) {
      if (!shown(form).has(value)) {
        const says = saysSomething(name, value);
        const of = this.of(form);
        this.name(form, { kind: 'hidden', label: visible(name), value, changed }, says);
        of.hidden += says || changed ? 0 : 1;
        of.hiddenChanged += !says && changed ? 1 : 0;
      }
    }
    world.dreyHidden!.first = false;
    return [...this.forms].map(([form, of]) => ({ form, ...of }));
  }

  private addHidden(element: Element, form: number, name: string, value: string): void {
    const { first, was } = world.dreyHidden!;
    if (first && !was.has(element)) {
      was.set(element, value);
    }
    if (value !== '' || was.get(element) !== value) {
      this.hidden.push({ form, name, value, changed: was.get(element) !== value });
    }
  }

  private name(form: number, one: Beside, says: boolean): void {
    if (says) {
      this.of(form).named.push(one);
    }
  }

  private of(form: number): { named: Beside[]; hidden: number; hiddenChanged: number } {
    const of = this.forms.get(form) ?? { named: [], hidden: 0, hiddenChanged: 0 };
    this.forms.set(form, of);
    return of;
  }
}
