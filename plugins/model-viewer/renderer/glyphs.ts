/**
 * The few glyphs the host's icon set does not have (a cube, the three
 * orthographic views, fit, grid, bounding box), drawn the way every Drey
 * icon is: 18 px on the 24-unit grid, stroke 1.5, round caps and joins,
 * `currentColor`, through the make of `shared/icon-make.ts` (req-412,
 * req-727). Everything else comes from `api.ui.icon`.
 */

import { applyIconMake } from '../../../shared/icon-make';

const PATHS = {
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  top: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 9h6v6H9z',
  front: 'M5 9h11v11H5zM5 9l4-5h11l-4 5M16 20l4-5V4',
  side: 'M8 9h11v11H8zM4 5l4 4M4 5v11l4 4',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  grid: 'M3 9h18M3 15h18M9 3v18M15 3v18',
  bbox: 'M4 4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M4 9v6M20 9v6M10 4h4M10 20h4',
} as const;

export type GlyphName = keyof typeof PATHS;

const SVG = 'http://www.w3.org/2000/svg';

export function glyph(name: GlyphName): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  applyIconMake(svg);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
