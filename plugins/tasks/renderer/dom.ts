export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** A button of the panel; `label` is its tooltip and what a screen reader says where it shows no text of its own. */
export function button(
  className: string,
  onClick: (button: HTMLButtonElement) => void,
  label?: string,
): HTMLButtonElement {
  const node = el('button', className);
  node.type = 'button';
  if (label !== undefined) {
    node.title = label;
    node.setAttribute('aria-label', label);
  }
  node.addEventListener('click', () => onClick(node));
  return node;
}
