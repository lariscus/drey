import { EditorView } from '@codemirror/view';
import { TERMINAL_HOST_ATTRIBUTE, insideTerminal } from '../../../shared/terminal/keys';

/**
 * Puts the keyboard into one area where work goes on there, without scrolling anything. An area is the element of a
 * panel frame, of a pane or of a whole-space view; `body` is the part of it under its header.
 */

export interface AreaElements {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  /** The element of this area focused last, if any. */
  readonly last: HTMLElement | null;
  /** The area is used through its field: `F6` lands there, not on what had the keys before (Search). */
  readonly fieldFirst: boolean;
}

/** An element that wants to say itself where the keys go; it calls `preventDefault()` when it has taken them. */
export const AREA_ENTRY_ATTRIBUTE = 'data-area-entry';
export const AREA_ENTER_EVENT = 'drey-area-enter';

const CONTROLS = // i18n-ignore: a selector
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, [contenteditable="true"], [tabindex]';
const FIELDS = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]';

export function isShown(element: Element): boolean {
  return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

const usable = (element: HTMLElement): boolean =>
  !element.matches(':disabled') && element.closest('[inert]') === null && isShown(element);

/** Gives `element` the keys with the focus ring; false when it did not take them. */
function take(element: HTMLElement): boolean {
  const view = element.classList.contains('cm-content') ? EditorView.findFromDOM(element) : null;
  if (view) {
    // The editor's own focus keeps the caret where it stood.
    view.focus();
  } else {
    element.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  }
  return element.ownerDocument.activeElement === element;
}

/** The terminal's input: the one he typed in last, else the pane that is not dimmed. */
function terminalInputs(area: AreaElements): HTMLElement[] {
  const inputs = [...area.body.querySelectorAll<HTMLElement>(`[${TERMINAL_HOST_ATTRIBUTE}] textarea`)];
  const rank = (input: HTMLElement): number => {
    if (input === area.last) {
      return 0;
    }
    return input.closest('.drey-terminal--dimmed') === null ? 1 : 2;
  };
  return inputs.sort((a, b) => rank(a) - rank(b));
}

/** What is tried, best first. */
function candidates(area: AreaElements): HTMLElement[] {
  const last = area.last !== null && area.body.contains(area.last) ? area.last : null;
  const terminals = terminalInputs(area);
  const first = [...area.body.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => el.tabIndex >= 0);
  const editors = [...area.body.querySelectorAll<HTMLElement>('.cm-content[contenteditable="true"]')];
  const work = area.root.matches('app-pane-leaf') ? editors.slice(0, 1) : [];
  const field = area.fieldFirst ? [...area.body.querySelectorAll<HTMLElement>(FIELDS)] : [];
  const remembered = last !== null && !insideTerminal(last) ? [last] : [];
  return [...terminals, ...work, ...field, ...remembered, ...first];
}

/** The keys go into the area; with nothing usable in it, to the control of its header. */
export function focusArea(area: AreaElements): void {
  for (const entry of area.body.querySelectorAll(`[${AREA_ENTRY_ATTRIBUTE}]`)) {
    const event = new CustomEvent(AREA_ENTER_EVENT, { cancelable: true });
    entry.dispatchEvent(event);
    if (event.defaultPrevented) {
      return;
    }
  }
  if (candidates(area).some((element) => usable(element) && take(element))) {
    return;
  }
  const header = area.root.querySelector<HTMLElement>('.head button');
  if (header !== null && take(header)) {
    return;
  }
  area.root.tabIndex = -1;
  take(area.root);
}
