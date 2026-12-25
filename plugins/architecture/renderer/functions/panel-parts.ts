import type { Place } from '../../shared/functions/function-picture';
import { button, el, setClosed } from '../dom';
import { fileName, type Acts } from './shown';

export const heading = (text: string): HTMLElement => el('h3', 'function-head', text);

/** A name in the code's own type. */
export const code = (text: string): HTMLElement => el('code', 'function-code', text);

/** A place that opens in Drey: the file with its line, or the line alone where the file was just named. */
export function placeLink(acts: Acts, place: Place, isShort = false): HTMLElement {
  const { t } = acts.api.i18n;
  const { file, line } = place;
  const isEdited = acts.isEdited(file);
  const node = button('function-place', () => acts.open(place), isShort ? `:${line}` : `${fileName(file)}:${line}`, isEdited ? acts.api.ui.icon('pencil', 12) : null);
  const tip = t('architecture.open.line', { path: file, line: String(line) });
  setClosed(node, isEdited ? `${tip}\n${t('architecture.edited.file')}` : tip, acts.closed(file));
  return node;
}

/** A list that shows its first rows, and the rest on a click. */
export function folded({ api }: Acts, rows: readonly HTMLElement[], first: number): HTMLElement {
  const { t } = api.i18n;
  const root = el('div', '');
  let isOpen = false;
  const draw = (): void => {
    const toggle = button('function-place', () => {
      isOpen = !isOpen;
      draw();
      root.querySelector<HTMLElement>('.is-more')?.focus();
    }, isOpen ? t('architecture.panel.fewer') : t('architecture.panel.more', { n: rows.length - first }));
    toggle.classList.add('is-more');
    toggle.setAttribute('aria-expanded', String(isOpen));
    root.replaceChildren(...(isOpen ? rows : rows.slice(0, first)), ...(rows.length > first ? [toggle] : []));
  };
  draw();
  return root;
}
