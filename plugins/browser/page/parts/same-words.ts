/** Several buttons that are called the same, such as a Delete in every line of a list, are told apart by their line. */
import type { Control } from '../../shared/controls.js';
import { elementAbove, matches } from './dom.js';
import type { Typed } from './typed.js';
import { textBelow } from './words.js';

const LINE = 'li, tr, article, [role="row" i], [role="listitem" i], [role="option" i]';
const MOST = 80;

function lineOf(element: Element): Element | null {
  let at = elementAbove(element);
  while (at !== null && !matches(at, LINE)) {
    at = elementAbove(at);
  }
  return at;
}

export function withLines(controls: readonly Control[], elementOf: (id: string) => Element | null, typed: Typed): readonly Control[] {
  const buttons = controls.filter(({ kind }) => kind === 'button');
  const count = new Map<string, number>();
  buttons.forEach(({ label }) => count.set(label, (count.get(label) ?? 0) + 1));
  return controls.map((control) => {
    const element = control.kind === 'button' && (count.get(control.label) ?? 0) > 1 ? elementOf(control.id) : null;
    const line = element === null ? null : lineOf(element);
    const words = line === null ? '' : textBelow(line, MOST, typed);
    const own = control.shown ?? control.label;
    const row = (own !== '' && words.endsWith(own) ? words.slice(0, -own.length) : words).trim();
    return row === '' ? control : { ...control, row };
  });
}
