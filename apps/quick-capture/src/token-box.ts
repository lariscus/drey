/** Where a piece of a text field's text stands on the screen, in the window's CSS pixels. */
export interface TextBox {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

/** What makes the copy wrap its text exactly as the field does. */
const COPIED = ['font', 'letter-spacing', 'line-height', 'tab-size', 'text-indent', 'text-transform', 'word-spacing', 'white-space', 'overflow-wrap', 'word-break', 'padding'];

/**
 * A text field says nothing about where its characters are, so the text up to `to` is laid out once more in an unseen
 * copy. The box covers every line from `from` to `to`, at the height of the whole line.
 */
export function textBox(field: HTMLTextAreaElement, from: number, to: number): TextBox {
  const style = getComputedStyle(field);
  const copy = document.createElement('div');
  for (const property of COPIED) {
    copy.style.setProperty(property, style.getPropertyValue(property));
  }
  Object.assign(copy.style, { position: 'absolute', top: '0', left: '0', visibility: 'hidden', boxSizing: 'border-box', width: `${field.clientWidth}px` });
  const piece = document.createElement('span');
  piece.textContent = field.value.slice(from, to);
  copy.append(field.value.slice(0, from), piece);
  document.body.append(copy);
  const line = parseFloat(style.lineHeight);
  const inLine = (piece.getClientRects()[0]?.height ?? line) - line;
  const at = field.getBoundingClientRect();
  const x = at.left + field.clientLeft + piece.offsetLeft;
  const y = at.top + field.clientTop - field.scrollTop + piece.offsetTop + inLine / 2;
  const height = piece.offsetHeight - inLine;
  copy.remove();
  return { left: x, top: y, bottom: y + height };
}
