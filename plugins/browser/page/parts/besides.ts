/**
 * What a form sends besides the fields a person sees (ADR-0189): boxes and choices that are not drawn, files, and hidden
 * values. All of it is told with its name; what is certainly a mark of the page's own, long and random, is told apart.
 */
import type { Beside, Besides, ControlKind } from '../../shared/controls.js';
import { visible } from '../../shared/plain-text.js';
import { attribute, matches } from './dom.js';

const FILE = 'input[type=file i]';
const HIDDEN = 'input[type=hidden i]';
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const LONG = 16;
const PIECE = 8;

/** Letters and digits change all the time, as nobody writes. */
function isRandom(piece: string): boolean {
  const changes = piece.match(/[A-Za-z](?=\d)|\d(?=[A-Za-z])/g)?.length ?? 0;
  return piece.length >= PIECE && changes >= piece.length / 8 && !/[a-z]{6}|[A-Z]{6}/.test(piece);
}

/** Each piece between two signs must be random by itself. In doubt it is no mark, and is read like everything else. */
export const isMark = (value: string): boolean => UUID.test(value) || (value.length >= LONG && /^[!-~]+$/.test(value) && value.replace(/=+$/, '').split(/[^A-Za-z\d]+/).every(isRandom));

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

/** Collects them while the page is gone through. */
export class BesidesOf {
  private readonly items = new Map<number, Beside[]>();
  private readonly names = new Map<string, number>();

  static isOne(element: Element): boolean {
    return matches(element, `${FILE}, ${HIDDEN}`);
  }

  /** One that sends something and cannot be seen, or a file. */
  add({ element, form, kind, label, now }: Held): void {
    const name = attribute(element, 'name') ?? '';
    if (name === '' || matches(element, ':disabled')) {
      return; // no browser sends it
    }
    const told = { id: this.idOf(form, name), changed: false, mark: false };
    if (matches(element, HIDDEN)) {
      this.put(form, { ...told, kind: 'hidden', label: visible(name), value: now, changed: this.isChanged(element, now), mark: isMark(now) });
    } else if (matches(element, FILE)) {
      this.putFilled(form, { ...told, kind: 'file', label, value: now.replace(/^.*[\\/]/, '') });
    } else if (kind !== 'tick') {
      this.putFilled(form, { ...told, kind: 'field', label, value: now });
    } else if (now === 'yes') {
      this.put(form, { ...told, kind: 'tick', label, value: '' });
    }
  }

  /** `forms`: where each form goes, by its number. */
  all(forms: readonly Omit<Besides, 'form' | 'items'>[]): readonly Besides[] {
    world.dreyHidden!.first = false;
    return forms.map((one, form) => ({ form, ...one, items: this.items.get(form) ?? [] }));
  }

  private isChanged(element: Element, value: string): boolean {
    const { first, was } = world.dreyHidden!;
    if (first && !was.has(element)) {
      was.set(element, value);
    }
    return was.get(element) !== value;
  }

  /** The same name can stand in a form more than once. */
  private idOf(form: number, name: string): string {
    const key = JSON.stringify([form, name]);
    const count = this.names.get(key) ?? 0;
    this.names.set(key, count + 1);
    return `${name} ${count}`;
  }

  private putFilled(form: number, one: Beside): void {
    if (one.value !== '') {
      this.put(form, one);
    }
  }

  private put(form: number, one: Beside): void {
    this.items.set(form, [...(this.items.get(form) ?? []), one]);
  }
}
