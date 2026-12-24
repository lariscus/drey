/**
 * The one icon make (req-412, board Polish 1; 18 px and stroke 1.5 since req-727, the polish pass): every icon of the
 * base, of the plugins (`api.ui.icon` and the plugins' own glyph helpers) and of the shared editor library is 18 px on the
 * 24-unit grid with a 1.5 stroke, round caps and joins; a disclosure chevron is 16 px. The constants live in
 * `shared/icon-make.ts` and nothing draws an icon any other way: a file that creates an SVG is either one of the icon
 * factories -- which take the make from there and write no size or stroke of their own -- or on the list of the SVGs
 * that are not icons. The old make (16 px, stroke 1.75) is written nowhere. `src/app/icons/icon.spec.ts` pins the
 * component; this spec reads the sources.
 */
import { describe, expect, it } from 'vitest';
import { filesIn, linesThat, textOf } from './files';
import { rows, table } from './lists';

/** The icon factories: each takes the make from `shared/icon-make.ts`. */
const ICON_FACTORIES = rows('iconFactories');
/** A listed file that has gone fails until it leaves the list; a new SVG that is not an icon needs a place there. */
const NOT_ICONS = table('notIcons');

/** The make of req-412, written by hand: each pattern is the old size or the old stroke on an icon. */
const OLD_MAKE = [
  /stroke-width=\\?["']1\.75/,
  /strokeWidth:\s*["']1\.75["']/,
  /["']stroke-width["'],\s*["']1\.75["']/,
  /<svg[^>]*\bwidth="16"[^>]*\bheight="16"/,
  /width:\s*16,\s*height:\s*16,\s*viewBox/,
  /\["width",\s*"16"\],\s*\["height",\s*"16"\]/,
  /setAttribute\(["']width["'],\s*["']16["']\)/,
];

const FILES = filesIn(['src', 'plugins', 'libs/markdown-surface', 'shared'], /\.(ts|html)$/);
const createsSvg = (text: string): boolean => /<svg[\s>]/.test(text) || /createElementNS\([^)]*,\s*["']svg["']\)/.test(text);

describe('the one icon make (req-412, req-727)', () => {
  it('every file that creates an SVG is an icon factory or one of the SVGs that are not icons', () => {
    // A new SVG is an icon until it is classified: draw it through the make, or name it under NOT_ICONS with its reason.
    const listed = new Set([...ICON_FACTORIES, ...Object.keys(NOT_ICONS)]);
    const unlisted = FILES.filter((file) => createsSvg(textOf(file)) && !listed.has(file));
    expect(unlisted).toEqual([]);
    expect(ICON_FACTORIES.filter((file) => !createsSvg(textOf(file)) && !/iconMarkup/.test(textOf(file)))).toEqual([]);
  });

  it('every icon factory takes the make and writes no size or stroke of its own', () => {
    const bad: string[] = [];
    for (const file of ICON_FACTORIES) {
      const text = textOf(file);
      if (!/applyIconMake\(|iconMarkup\(/.test(text)) {
        bad.push(`${file}: draws an icon without the make`);
      }
      if (/setAttribute\(["'](width|height|stroke-width|stroke-linecap|stroke-linejoin)["']/.test(text)) {
        bad.push(`${file}: writes a size or a stroke of its own`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('every listed file is still there and still creates an SVG: none has gone', () => {
    const gone = Object.keys(NOT_ICONS).filter((file) => !createsSvg(textOf(file)));
    expect(gone).toEqual([]);
  });

  it('the old make, 16 px at a 1.75 stroke, is written nowhere in the desk or the editor library', () => {
    expect(linesThat(FILES, (line) => OLD_MAKE.some((pattern) => pattern.test(line)))).toEqual([]);
  });

});

describe('Mission Control, the phone pages and the Service window take the make (req-730)', () => {
  const APPS = ['apps', 'libs/mission-ui/src'];
  const templates = filesIn(APPS, /\.html$/);
  const styles = filesIn(APPS, /\.css$/);

  it('every inline icon is drawn at a 1.5 stroke: no other stroke width on an icon of the templates or the stylesheets', () => {
    expect(linesThat(templates, (line) => /stroke-width="(?!1\.5")/.test(line) || /\[stroke\]=/.test(line))).toEqual([]);
    expect(linesThat(styles, (line) => /(?<![\w-])stroke-width:\s*(?!1\.5\b)\S/.test(line) && !/guard:/.test(line))).toEqual([]);
  });

  it('no icon is drawn at 20 px, the size the old phone make used beside 22', () => {
    expect(linesThat(templates, (line) => /<mc-ph-icon[^>]*\[size\]="20"/.test(line) || /<svg width="20" height="20"/.test(line))).toEqual([]);
  });
});
