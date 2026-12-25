// i18n: catalog
/** What the parts of the change report share: elements, sentences with a name in them, findings. */
import type { I18n, MessageKey } from '../../../shared/i18n';
import { isLoud, type ReportFinding } from '../../../shared/cards/change-report-model';
import { withNamedSigns } from '../../../shared/architecture-change';
import type { CommentPort } from './change-report-comments';

export interface ChangeReportDeps {
  readonly t: I18n['t'];
  readonly icon: (name: string, size?: number) => Element;
  /** Draws a diagram, or shows `asText` where it cannot be drawn. Without it a diagram stands as its text. */
  readonly diagram?: (source: string, asText: () => HTMLElement) => HTMLElement;
  /** The report takes comments. */
  readonly comments?: CommentPort;
}

export type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...content: readonly Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== '') {
    node.className = className;
  }
  node.append(...content);
  return node;
}

export function button(className: string, onClick: () => void, ...content: readonly Child[]): HTMLButtonElement {
  const node = el('button', className, ...content);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/** Words a model wrote: always text, never markup, and a sign nobody would see is written out. */
export const words = (text: string): string => text.split('\n').map(withNamedSigns).join('\n');

/** What tells a control from the others around it when all of them are drawn again; `data-control` where its words change. */
const nameOf = (node: HTMLElement): string => [node.className, node.dataset['control'] ?? node.getAttribute('aria-label') ?? node.textContent].join('|');

/** Where the focus is within `root`, to give it back to the same control of what is drawn in its place. */
export function focusIn(root: HTMLElement): ((next: HTMLElement) => void) | null {
  const node = document.activeElement;
  if (!(node instanceof HTMLElement) || node === root || !root.contains(node)) {
    return null;
  }
  const same = (within: HTMLElement): readonly HTMLElement[] => [...within.querySelectorAll<HTMLElement>(node.tagName)].filter((one) => nameOf(one) === name);
  const name = nameOf(node);
  const at = same(root).indexOf(node);
  return (next) => same(next)[at]?.focus({ preventScroll: true });
}

/** A sentence of the catalog with elements at the places of its parameters. */
export function sentence(t: I18n['t'], key: MessageKey, places: Readonly<Record<string, Child>>): readonly Child[] {
  const names = Object.keys(places);
  const mark = (at: number): string => String.fromCodePoint(0xe000 + at);
  const text = t(key, Object.fromEntries(names.map((name, at) => [name, mark(at)])));
  return text.split(/([\ue000-\ue0ff])/).flatMap((part) => {
    const at = part.length === 1 ? part.charCodeAt(0) - 0xe000 : -1;
    const place = names[at];
    return place === undefined ? (part === '' ? [] : [part]) : [places[place] ?? ''];
  });
}

const WEIGHTS = {
  refused: 'cards.change.finding.refused',
  contradicts: 'cards.change.finding.contradicts',
  not_found: 'cards.change.finding.not_found',
  noted: 'cards.change.finding.noted',
} as const satisfies Record<ReportFinding['weight'], MessageKey>;

/** An icon that says something: its words are its tooltip and its name for a screen reader. */
export function sign(icon: Element, className: string, name: string): HTMLElement {
  const node = el('span', className, icon);
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', name);
  node.title = name;
  return node;
}

/** `lineOf` adds the line of the plan a finding is about. */
export function findingsList({ t, icon }: ChangeReportDeps, findings: readonly ReportFinding[], lineOf?: (line: number) => HTMLElement): readonly HTMLElement[] {
  if (findings.length === 0) {
    return [];
  }
  const rows = findings.map((finding) => {
    const loud = isLoud(finding);
    return el('li', loud ? 'cr-finding is-loud' : 'cr-finding', sign(icon(loud ? (lineOf === undefined ? 'triangle-alert' : 'circle-alert') : 'info', 16), 'cr-sign', t(WEIGHTS[finding.weight])), el('span', '', words(finding.text), ...(lineOf === undefined ? [] : [' ', lineOf(finding.line)])));
  });
  return [el('ul', 'cr-findings', ...rows)];
}
