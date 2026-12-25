import type { Connection, Field, Member, Place } from '../../shared/functions/function-picture';
import { button, el, setClosed } from '../dom';
import { fileName, reachText, type Acts, type PanelActs } from './shown';

export const titleOf = (name: HTMLElement, note: string): HTMLElement => el('div', 'function-title', name, el('span', 'function-quiet', note));

export const heading = (text: string): HTMLElement => el('h3', 'function-head', text);

/** A name in the code's own type. */
export const code = (text: string): HTMLElement => el('code', 'function-code', text);

/** A place that opens in Drey: the file with its line, or the line alone where the file was just named. */
export function placeLink(acts: PanelActs, place: Place, isShort = false): HTMLElement {
  const { t } = acts.api.i18n;
  const { file, line } = place;
  const isEdited = acts.isEdited(file);
  const node = button('function-place', () => acts.open(place), isShort ? `:${line}` : `${fileName(file)}:${line}`, isEdited ? acts.api.ui.icon('pencil', 12) : null);
  const tip = t('architecture.open.line', { path: file, line: String(line) });
  setClosed(node, isEdited ? `${tip}\n${t('architecture.edited.file')}` : tip, acts.closed(file));
  return node;
}

/** A list that shows its first rows, and the rest on a click. */
export const folded = (acts: PanelActs, rows: readonly HTMLElement[], first: number): HTMLElement => foldedUnder(acts, rows, acts.api.i18n.t('architecture.panel.more', { n: rows.length - first }), first);

/** The same with words of its own on what opens it. */
export function foldedUnder({ api }: PanelActs, rows: readonly HTMLElement[], words: string, first = 0): HTMLElement {
  const { t } = api.i18n;
  const root = el('div', '');
  let isOpen = false;
  const draw = (): void => {
    const toggle = button('function-place', () => {
      isOpen = !isOpen;
      draw();
      root.querySelector<HTMLElement>('.is-more')?.focus();
    }, isOpen ? t('architecture.panel.fewer') : words);
    toggle.classList.add('is-more');
    toggle.setAttribute('aria-expanded', String(isOpen));
    root.replaceChildren(...(isOpen ? rows : rows.slice(0, first)), ...(rows.length > first ? [toggle] : []));
  };
  draw();
  return root;
}

/** *Open in the document*, at the line that speaks of it; greyed with the reason where none does. */
export function documentButton(acts: PanelActs, page: string | null, line: number): HTMLElement {
  const { t } = acts.api.i18n;
  const node = button('btn', () => (page === null ? undefined : acts.open({ file: page, line })), acts.api.ui.icon('chevron-right', 16), t('architecture.document.open'));
  node.classList.add('function-own');
  const why = page === null ? t('architecture.bar.document_none') : line === 0 ? t('architecture.document.silent') : acts.closed(page);
  setClosed(node, t('architecture.open.line', { path: page ?? '', line: String(line) }), why);
  return node;
}

/** One connection as a way to its own panel. */
export function connectionLink(acts: Acts, connection: Connection, name = ''): HTMLElement {
  const label = connection.label === name ? null : code(connection.label);
  return button('function-link', () => acts.show({ chosen: { kind: 'connection', id: connection.id } }), name, name === '' || label === null ? null : ' ', label, ' ', el('span', 'function-small', reachText(acts.api, connection)));
}

/** What goes over an interface, and what comes back. */
export function shapesOf({ api }: PanelActs, { over, back }: Pick<Member, 'over' | 'back'>): readonly HTMLElement[] {
  const { t } = api.i18n;
  const quiet = (key: 'nothing' | 'unknown'): HTMLElement => el('p', 'function-quiet', t(`architecture.shape.${key}`));
  const isObject = back !== null && back.fields.length > 0;
  return [
    ...(over.length === 0 ? [heading(t('architecture.shape.over')), quiet('nothing')] : []),
    ...over.flatMap(({ name, fields }) => [heading(name === '' ? t('architecture.shape.over') : t('architecture.shape.over_named', { name })), ...fieldsOf(fields)]),
    heading(isObject ? t('architecture.shape.back_named', { name: back.name }) : t('architecture.shape.back')),
    ...(back === null ? [quiet('unknown')] : back.name === 'void' ? [quiet('nothing')] : isObject ? fieldsOf(back.fields) : [code(back.name)]),
  ];
}

const fieldsOf = (fields: readonly Field[]): readonly HTMLElement[] =>
  fields.map(({ name, type }) => {
    const text = el('span', 'function-field-type', type);
    text.title = type;
    return el('div', 'function-row', code(name), text);
  });
