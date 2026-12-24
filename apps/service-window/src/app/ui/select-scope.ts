import { Directive } from '@angular/core';

const SCOPE = '[data-select-scope]';
const LINE = '[data-line]';

/**
 * Marks a view as one of the places Ctrl+A selects (req-774): the stream views, the log list and the
 * component list. The element takes the keyboard focus so a reader can scroll and select without a click,
 * and copying a full selection yields one plain line per `data-line` element.
 */
@Directive({
  selector: '[swSelectScope]',
  host: {
    'data-select-scope': '',
    tabindex: '0',
    '(copy)': 'onCopy($event)',
  },
})
export class SelectScope {
  onCopy(event: ClipboardEvent): void {
    const element = event.currentTarget as HTMLElement;
    const selection = element.ownerDocument.getSelection();
    if (!selection || !coversAll(selection, element) || !event.clipboardData) {
      return;
    }
    const lines = Array.from(element.querySelectorAll<HTMLElement>(LINE), lineText).filter((line) => line !== '');
    if (lines.length === 0) {
      return;
    }
    event.clipboardData.setData('text/plain', lines.join('\n'));
    event.preventDefault();
  }
}

function coversAll(selection: Selection, element: HTMLElement): boolean {
  if (selection.rangeCount !== 1) {
    return false;
  }
  const range = selection.getRangeAt(0);
  return (
    range.startContainer === element &&
    range.startOffset === 0 &&
    range.endContainer === element &&
    range.endOffset === element.childNodes.length
  );
}

/** The text of the elements that carry text themselves (time, role, text), joined by one space. */
function lineText(line: HTMLElement): string {
  const leaves: HTMLElement[] = line.children.length === 0 ? [line] : Array.from(line.querySelectorAll<HTMLElement>('*')).filter((e) => e.children.length === 0);
  return leaves
    .map((leaf) => (leaf.textContent ?? '').trim())
    .filter((text) => text !== '')
    .join(' ');
}

/** Where Ctrl+A goes: the last view the reader was in, else the first view on screen. */
export class SelectAll {
  private last: HTMLElement | null = null;

  /** Remembers the view a click or focus landed in; one outside every view keeps the earlier one. */
  note(target: EventTarget | null): void {
    const scope = target instanceof Element ? target.closest<HTMLElement>(SCOPE) : null;
    if (scope) {
      this.last = scope;
    }
  }

  /** Takes Ctrl+A; any other key (and Ctrl+A in a text field) is left alone. Returns nothing: Angular reads `false` as preventDefault. */
  handle(event: KeyboardEvent, doc: Document): void {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'a') {
      return;
    }
    if (isTextField(doc.activeElement) || isTextField(event.target)) {
      return;
    }
    const scope = this.last?.isConnected ? this.last : doc.querySelector<HTMLElement>(SCOPE);
    event.preventDefault();
    const selection = doc.getSelection();
    selection?.removeAllRanges();
    if (scope && selection) {
      const range = doc.createRange();
      range.selectNodeContents(scope);
      selection.addRange(range);
    }
  }
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable;
}
