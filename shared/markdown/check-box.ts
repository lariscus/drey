/**
 * The one drawn task checkbox (req-473):
 * the editor's Live Preview and the Find panel's task rows draw the same box from here. The look is
 * set inline, so every surface that renders a task (the main window, Mission Control's notes) gets it
 * without a stylesheet of its own: 16 px, a 1.75 px border in the field colour, radius 4; checked,
 * the box fills with the success green and the check takes its label colour (req-628) — never the
 * accent. The check and the struck-through text keep the meaning without the colour.
 */

/** The icon set's check (`src/app/icons/icon.ts`), drawn at 12 px inside the box. */
const CHECK_PATH = 'M20 6 9 17l-5-5';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** The box's inline look; exported for the spec. */
export const CHECK_BOX_STYLE: Readonly<Record<string, string>> = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  flex: 'none',
  width: '16px',
  height: '16px',
  border: '1.75px solid var(--field-border, #747980)',
  borderRadius: '4px',
  color: 'var(--text-primary, #f4f5f6)',
};

/** Sets `checked` on a box built by `buildCheckBox` (fill and check glyph). */
export function setCheckBox(box: HTMLElement, checked: boolean): void {
  box.classList.toggle('checked', checked);
  box.style.background = checked ? 'var(--success, #6cc581)' : 'transparent';
  box.style.border = `1.75px solid ${checked ? 'var(--success, #6cc581)' : 'var(--field-border, #747980)'}`;
  box.style.color = checked ? 'var(--on-role, #121315)' : 'var(--text-primary, #f4f5f6)';
  box.replaceChildren();
  if (checked) {
    const doc = box.ownerDocument;
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '3');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', CHECK_PATH);
    svg.appendChild(path);
    box.appendChild(svg);
  }
}

/** A drawn, presentational box (`span.check-box`); the caller owns the role and the click. */
export function buildCheckBox(doc: Document, checked: boolean): HTMLSpanElement {
  const box = doc.createElement('span');
  box.className = 'check-box';
  Object.assign(box.style, CHECK_BOX_STYLE);
  setCheckBox(box, checked);
  return box;
}
