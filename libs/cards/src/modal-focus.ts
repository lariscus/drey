/**
 * Keeps the keyboard inside an open modal dialog: Tab and Shift+Tab go round its controls, focus moves into it when it
 * opens, and back to where it was when it closes. One for the base's dialogs (`[appModalFocus]`), the plugins'
 * (`ui.showModal`) and Mission Control's sheets (`[mcModalFocus]`). Of several open dialogs the one opened last holds the keyboard.
 */
interface HeldDialog {
  readonly root: HTMLElement;
  /** Where focus was, best first: the opener, then where a dialog the opener stood in would send it. */
  readonly back: readonly HTMLElement[];
}

const open: HeldDialog[] = [];
const listeners = new Set<() => void>();

const CONTROLS = // i18n-ignore: a selector
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [contenteditable="true"], [tabindex]';

/** The controls Tab stops at, in order. Of a group of radio buttons only the chosen one is a stop. */
function stopsOf(root: HTMLElement): HTMLElement[] {
  const shown = (el: HTMLElement): boolean => el.checkVisibility?.({ visibilityProperty: true }) ?? true;
  const chosen = new Set([...root.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((radio) => radio.name));
  const passed = (el: HTMLElement): boolean => el instanceof HTMLInputElement && el.type === 'radio' && !el.checked && chosen.has(el.name);
  return [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => el.tabIndex >= 0 && el.closest('[inert]') === null && !passed(el) && shown(el));
}

function goRound(event: KeyboardEvent, root: HTMLElement): void {
  const stops = stopsOf(root);
  const active = document.activeElement;
  const at = stops.findIndex((stop) => stop === active);
  const inside = active !== null && active !== root && root.contains(active);
  const edge = event.shiftKey ? 0 : stops.length - 1;
  if (inside && at !== edge && stops.length > 0) {
    return; // the browser's own step stays in the dialog
  }
  event.preventDefault();
  event.stopPropagation();
  (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
}

const isTab = (event: KeyboardEvent): boolean => event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey;

/** Before anything else sees it: a Tab pressed outside must not reach the editor behind the dialog. */
function onKeyFirst(event: KeyboardEvent): void {
  const root = open.at(-1)?.root;
  if (root !== undefined && isTab(event) && !root.contains(document.activeElement)) {
    goRound(event, root);
  }
}

/** After the control that has focus: an editor or a menu in the dialog may use Tab itself. */
function onKeyLast(event: KeyboardEvent): void {
  const root = open.at(-1)?.root;
  if (root !== undefined && isTab(event) && !event.defaultPrevented) {
    goRound(event, root);
  }
}

/** Whether a modal dialog is open and holds the keyboard. */
export function modalOpen(): boolean {
  return open.length > 0;
}

/** `modalOpen()` changed. */
export function onModalOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Holds the keyboard in `root` until the returned function is called. Call it when the dialog opens. */
export function holdModalFocus(root: HTMLElement): () => void {
  const active = document.activeElement;
  const opener = active instanceof HTMLElement && active !== document.body ? [active] : [];
  const around = open.filter((dialog) => dialog.root.contains(active)).flatMap((dialog) => dialog.back);
  const held: HeldDialog = { root, back: [...opener, ...around] };
  if (open.push(held) === 1) {
    document.addEventListener('keydown', onKeyFirst, true);
    document.addEventListener('keydown', onKeyLast);
  }
  root.tabIndex = -1;
  root.style.outline = 'none';
  // A dialog that focuses a control of its own does it now or later; until then the keys go to the dialog itself.
  queueMicrotask(() => {
    if (open.at(-1) === held && root.isConnected && !root.contains(document.activeElement)) {
      root.focus({ preventScroll: true });
    }
  });
  if (open.length === 1) {
    listeners.forEach((listener) => listener());
  }
  return () => release(held);
}

function release(held: HeldDialog): void {
  const at = open.indexOf(held);
  if (at < 0) {
    return;
  }
  open.splice(at, 1);
  if (open.length === 0) {
    document.removeEventListener('keydown', onKeyFirst, true);
    document.removeEventListener('keydown', onKeyLast);
  }
  // Whatever the dialog's answer focused meanwhile keeps the keyboard.
  const active = document.activeElement;
  if (active === null || active === document.body || held.root.contains(active)) {
    held.back.find((el) => el.isConnected && !held.root.contains(el))?.focus({ preventScroll: true });
  }
  if (open.length === 0) {
    listeners.forEach((listener) => listener());
  }
}
