/** The mode on screen, as the theme service writes it on `<html data-theme>`. */
export type PageMode = 'dark' | 'light';

export const pageMode = (): PageMode => (document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark');

const redraws = new WeakMap<HTMLElement, () => void>();
let watched: WeakRef<HTMLElement>[] = [];
let observer: MutationObserver | null = null;
let seen: PageMode = 'dark';

/**
 * Calls `redraw` when the mode changes, for as long as `node` exists: for a drawing whose colours are fixed when it is
 * made (a Mermaid diagram), where every other surface follows the tokens by itself. Nothing has to be let go: a node
 * that is gone is forgotten with it.
 */
export function onPageMode(node: HTMLElement, redraw: () => void): void {
  redraws.set(node, redraw);
  watched.push(new WeakRef(node));
  if (observer !== null) {
    return;
  }
  seen = pageMode();
  observer = new MutationObserver(() => {
    if (pageMode() === seen) {
      return;
    }
    seen = pageMode();
    watched = watched.filter((ref) => ref.deref() !== undefined);
    for (const ref of [...watched]) {
      const alive = ref.deref();
      if (alive !== undefined) {
        redraws.get(alive)?.();
      }
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
