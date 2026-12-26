/**
 * DOM plumbing shared by the Live Preview block widgets (`widgets.ts`,
 * `mermaid-widget.ts`): the hover corner cluster, the `</>` / lens buttons
 * that sit in it, the "which clicks reach CodeMirror" predicate, and the
 * image-sizing helper. Kept separate so a widget file only pulls in the
 * chrome, not every sibling widget.
 */

import { iconMarkup } from '../../../../shared/icon-make';

/**
 * The make's `<svg>` opener around a stroked icon (the make lives in
 * `shared/icon-make.ts`, so the two icons we use never drift apart or from
 * the host's set). `paths` is the inner SVG markup.
 */
export function iconButton(className: string, title: string, paths: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.title = title;
  btn.innerHTML = iconMarkup() + paths + '</svg>';
  return btn;
}

/**
 * The hover corner cluster shared by rendered block widgets: a flex row
 * pinned to the widget's top-right that holds the `</>` "View source"
 * button and, where the widget has one, the zoom lens -- so the two never
 * stack on top of each other. Returns the container for the caller to
 * append its buttons into.
 */
export function appendTools(parent: HTMLElement): HTMLElement {
  // A `<span>`, not a `<div>`: `ImageWidget` is an *inline* replace
  // decoration, so its DOM should stay inline-level. `display:flex` in the
  // theme still lays the buttons out in a row (the element is
  // `position:absolute`, so it's out of flow anyway).
  const tools = document.createElement('span');
  tools.className = 'lp-tools';
  parent.appendChild(tools);
  return tools;
}

/**
 * The `</>` "View source" affordance on rendered block widgets
 * (Obsidian-style): clicking it drops the cursor into the block's source.
 * It is the ONE part of such a widget whose events go to CodeMirror (see
 * `ignoreWidgetEvent`) -- everything else stays interactive widget content,
 * so e.g. a `<details>` summary toggles instead of yanking the user into
 * the source.
 */
export function makeEditButton(): HTMLButtonElement {
  return iconButton('lp-edit', 'View source', '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>');
}

/**
 * The magnifier-with-`+` lens that opens an embed (image or diagram) in the
 * shared full-app viewer. It handles its own click and `stopPropagation`s,
 * so CodeMirror never sees it -- no `ignoreEvent` override needed for it.
 */
export function makeLensButton(onActivate: () => void, extraClass?: string): HTMLButtonElement {
  const lens = iconButton(
    extraClass ? `lp-lens ${extraClass}` : 'lp-lens',
    'Open full view',
    '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
  );
  lens.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onActivate();
  });
  return lens;
}

/**
 * The stop button of a rendering widget (a PlantUML render, req-654c): a
 * square in the hover cluster; it handles its own click like the lens.
 */
export function makeStopButton(title: string, onActivate: () => void): HTMLButtonElement {
  const stop = iconButton('lp-stop', title, '<rect x="6" y="6" width="12" height="12" rx="1.5"/>');
  stop.setAttribute('aria-label', title);
  stop.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onActivate();
  });
  return stop;
}

/**
 * What of a block widget is CodeMirror's: the `</>` button and every error
 * box (mermaid / PlantUML source, unresolvable PDF reference, failed
 * formula). One list for `ignoreEvent` and the click that reveals the source.
 */
export const REVEAL_TARGETS = '.lp-edit, .lp-mermaid-error, .lp-pdf-error, .lp-math-error';

/**
 * `true` (= CodeMirror ignores it) for everything outside
 * {@link REVEAL_TARGETS} -- clicking an error message anywhere should drop
 * the cursor into the source to fix it, not stay swallowed by the widget.
 */
export function ignoreWidgetEvent(event: Event): boolean {
  if (!(event.target instanceof Element)) {
    return true;
  }
  return event.target.closest(REVEAL_TARGETS) === null;
}

/** Apply an Obsidian-style `![alt|300x200]` size suffix as CSS px. */
export function applyImageSize(
  img: HTMLImageElement,
  width: number | null,
  height: number | null,
): void {
  if (width !== null) {
    img.style.width = `${width}px`;
  }
  if (height !== null) {
    img.style.height = `${height}px`;
  }
}
