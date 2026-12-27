/**
 * What the owner or the Assistant wrote into a field since this script first looked at the page: the text itself, so that
 * one the page puts in its place is the page's again. A page can make its own change look typed, so of the owner's only
 * what comes with a key, a paste or a drop of his in that field counts.
 */
interface World {
  dreyWritten?: WeakMap<Element, string>;
}
const world = globalThis as World;

/** Own only: an element with this id answers to the same name. */
const known = (): WeakMap<Element, string> | null => (Object.hasOwn(world, 'dreyWritten') && world.dreyWritten instanceof WeakMap ? world.dreyWritten : null);

/** The text comes in while the browser is still at one of these. */
const HIS = ['keydown', 'keypress', 'paste', 'cut', 'drop', 'compositionupdate', 'compositionend'];

/** Hears from now on what is typed. */
export function hearTyping(textOf: (element: Element) => string): void {
  if (known() !== null) {
    return;
  }
  world.dreyWritten = new WeakMap();
  let at: EventTarget | undefined;
  const hear = (type: string, act: (target: EventTarget | undefined) => void): void =>
    addEventListener(type, (event) => event.isTrusted && act(event.composedPath()[0]), { capture: true });
  HIS.forEach((type) =>
    hear(type, (target) => {
      at = target;
      setTimeout(() => (at = undefined));
    }),
  );
  hear('input', (target) => {
    if (target instanceof Element && target === at) {
      wrote(target, textOf(target));
    }
  });
}

export const wrote = (element: Element, text: string): void => void known()?.set(element, text);
export const isWritten = (element: Element, now: string): boolean => known()?.get(element) === now;
