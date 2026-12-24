/**
 * The one icon make (req-412; 18 px and stroke 1.5 since req-727, the polish pass): every icon of the base, of the plugins
 * (`api.ui.icon` and the plugins' own glyph helpers) and of the shared editor library is drawn on the 24-unit grid with
 * round caps and joins, in `currentColor`, `ICON_SIZE` wide at `ICON_STROKE`. A disclosure chevron -- a tree's twist, a
 * panel header's or a month's fold chevron, a picker's caret, a chip's remove cross -- is the make's one other size,
 * `CHEVRON_SIZE`, as the polish-pass board draws it. `applyIconMake` writes the make onto an SVG element and `iconMarkup`
 * opens one for a string-built icon; `test-support/look/icon-make.spec.ts` fails on an icon drawn any other way.
 */
export const ICON_SIZE = 18;
export const ICON_STROKE = 1.5;
export const CHEVRON_SIZE = 16;

/** What `applyIconMake` needs of an `<svg>`: typed structurally, so this file stays free of the DOM lib like the rest of `shared/`. */
export interface IconSvg {
  setAttribute(name: string, value: string): void;
}

/** Writes the make onto an icon's `<svg>`: its size, stroke, caps and joins. */
export function applyIconMake(svg: IconSvg, size: number = ICON_SIZE): void {
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(ICON_STROKE));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
}

/** The opening tag of the make, for an icon assembled as markup. */
export function iconMarkup(size: number = ICON_SIZE): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`;
}

/** The size `api.ui.icon(name, size)` is asked for: the chevron size is honoured, any other argument is ignored (req-412). */
export function iconSizeFor(asked: number | undefined): number {
  return asked === CHEVRON_SIZE ? CHEVRON_SIZE : ICON_SIZE;
}
