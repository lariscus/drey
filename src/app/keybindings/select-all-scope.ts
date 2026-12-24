/**
 * Select all, scoped (D-207). The browser's own Ctrl+A selects the whole
 * window; here it selects only the content of the focused area:
 *
 * - in a field or an editable surface (`<input>`, `<textarea>`, CodeMirror's
 *   contenteditable) nothing changes, the field's own select-all runs;
 * - in a read-only region that marked itself a scope (`data-select-scope`,
 *   made focusable with `tabindex`; the transcript does) the selection is that
 *   region's contents;
 * - anywhere else Ctrl+A does nothing, rather than selecting the chrome.
 */

/** The attribute a read-only region carries to receive select-all. */
export const SELECT_ALL_SCOPE_ATTR = 'data-select-scope';

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function elementOf(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  return target instanceof Node ? target.parentElement : null;
}

/** Whether the target is a field or editable surface that handles select-all itself. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return elementOf(target)?.closest(EDITABLE) != null;
}

/** The nearest scope around the target, if any. */
export function selectAllScopeOf(target: EventTarget | null): HTMLElement | null {
  return elementOf(target)?.closest<HTMLElement>(`[${SELECT_ALL_SCOPE_ATTR}]`) ?? null;
}

/** Makes the scope's contents the document selection. */
export function selectScopeContents(scope: HTMLElement): void {
  const selection = scope.ownerDocument.defaultView?.getSelection();
  if (!selection) {
    return;
  }
  const range = scope.ownerDocument.createRange();
  range.selectNodeContents(scope);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Select-all from a menu or a command: true when a scope took it, false when the caller should fall through (a field). */
export function selectAllInFocus(doc: Document): boolean {
  const active = doc.activeElement;
  if (isEditableTarget(active)) {
    return false;
  }
  const scope = selectAllScopeOf(active);
  if (scope) {
    selectScopeContents(scope);
  }
  return true;
}

/**
 * The keydown half: handles an unbound Ctrl/Cmd+A. Returns true when it
 * consumed the event (default prevented), false for a field or editor.
 */
export function handleSelectAllKey(event: KeyboardEvent): boolean {
  if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) {
    return false;
  }
  if (isEditableTarget(event.target)) {
    return false;
  }
  event.preventDefault();
  const scope = selectAllScopeOf(event.target);
  if (scope) {
    selectScopeContents(scope);
  }
  return true;
}
