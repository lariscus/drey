/** The fields somebody filled in since this script first looked at the page: the owner, or the Assistant. What stood there before is the page's own. */
interface World {
  dreyTouched?: WeakSet<Element>;
}
const world = globalThis as World;

/** Own only: an element with this id answers to the same name. */
const known = (): WeakSet<Element> | null => (Object.hasOwn(world, 'dreyTouched') && world.dreyTouched instanceof WeakSet ? world.dreyTouched : null);

/** Hears from now on what is typed; a page's own script cannot send such an event. */
export function hearTyping(): void {
  if (known() !== null) {
    return;
  }
  world.dreyTouched = new WeakSet();
  const hear = (event: Event): void => {
    const [target] = event.composedPath();
    if (event.isTrusted && target instanceof Element) {
      touch(target);
    }
  };
  addEventListener('input', hear, { capture: true });
}

export const touch = (element: Element): void => void known()?.add(element);
export const isTouched = (element: Element): boolean => known()?.has(element) ?? false;
