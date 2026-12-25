/** Small DOM builders, so that the files beside read as what they draw. */
import { partsOf } from '../shared/text-room';

type Child = Node | string | null;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, ...children: readonly Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (name !== '') {
    node.className = name;
  }
  node.append(...children.filter((child): child is Node | string => child !== null));
  return node;
}

export function button(name: string, onClick: () => void, ...children: readonly Child[]): HTMLButtonElement {
  const node = el('button', name, ...children);
  node.type = 'button';
  node.addEventListener('click', () => {
    if (node.getAttribute('aria-disabled') !== 'true') {
      onClick();
    }
  });
  return node;
}

/** An action that cannot be used now keeps its place; its tooltip says why. */
export function setClosed(node: HTMLButtonElement, name: string, why: string | null): void {
  node.setAttribute('aria-disabled', String(why !== null));
  node.title = why ?? name;
}

export function iconButton(icon: Element, name: string, onClick: () => void): HTMLButtonElement {
  const node = button('icon-btn', onClick, icon);
  node.title = name;
  node.setAttribute('aria-label', name);
  return node;
}

/** A name of the code that may go on in the next line where a word of it begins. */
export function named(tag: 'span' | 'strong' | 'code', className: string, text: string): HTMLElement {
  const node = el(tag, className);
  partsOf(text).forEach((part, at) => node.append(...(at === 0 ? [] : [document.createElement('wbr')]), part));
  return node;
}

export function svg(tag: string, attributes: Readonly<Record<string, string>>): SVGElement {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
}
