import { describe, expect, it } from 'vitest';
import { filesIn, textOf } from './files';
import { rows } from './lists';

/**
 * A browser tab's page is a native view painted above the whole window (ADR-0042), so a menu that does not hold the
 * overlay guard can open behind it. A plugin holds it through `api.ui.holdOverlay` (`showModal` holds it itself).
 * Dialogs and menus of Drey's templates: `shared/overlay-guard.spec.ts`.
 */
const isSource = (name: string): boolean => !/\.harness\.ts$|-(?:fixtures|fake)\.ts$/.test(name);

/** What shows an element and holds the guard for it; a hold without an argument is for the one overlay of its file. */
const HOLDS = /(?<!function )\b(?:holdOverlay|hold|showOverlay|overlayShown|float|showAnchoredPicker)\(\s*(\w*)/g;

/**
 * The elements a source puts over the page (on the body, or as a menu in its own panel) more often than it holds the
 * guard for them, by name. A menu counts as held with the box it was put into.
 */
function unheld(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const all = (pattern: RegExp): string[] => [...code.matchAll(pattern)].map((hit) => hit[1]!);
  const onBody = all(/document\.body\.(?:append|appendChild)\((?:\w+, )*(\w+)\)/g);
  const menus = all(/(\w+)\.setAttribute\('role', 'menu'\)/g);
  const holds = all(HOLDS);
  const names = [...new Set([...onBody, ...menus])];
  const times = (list: readonly string[], ...of: string[]): number => list.filter((name) => of.includes(name)).length;
  return names.filter((name) => {
    const boxes = all(new RegExp(`(\\w+)\\.(?:append|appendChild)\\([^;]*\\b${name}\\b[^;]*\\);`, 'g')).filter((box) => box !== 'body');
    const opened = Math.max(times(onBody, name), times(menus, name));
    return times(holds, name, ...boxes, ...(names.length === 1 ? [''] : [])) < opened;
  });
}

describe('menus above a browser page', () => {
  it('every menu that code puts on the page holds it, each for itself', () => {
    const sources = filesIn(['src/app', 'plugins'], /\.ts$/).filter((file) => isSource(file) && /^(src\/app|plugins\/[^/]+\/renderer)\//.test(file));
    const missing = sources.flatMap((file) => unheld(textOf(file)).map((name) => `${file.replace(/^(src\/app|plugins)\//, '')}: ${name}`));
    expect(missing.sort()).toEqual(rows('noOverlay').sort());
  });

  it('sees a second menu that a file forgets', () => {
    const held = "document.body.append(menu);\nui.holdOverlay(menu);\n";
    expect(unheld(held)).toEqual([]);
    expect(unheld(`${held}document.body.append(backdrop, box);\n`)).toEqual(['box']);
    expect(unheld(`${held}sub.setAttribute('role', 'menu');\n`)).toEqual(['sub']);
    expect(unheld("list.setAttribute('role', 'menu');\nbox.append(head, list);\nshowAnchoredPicker(box, anchor);\n")).toEqual([]);
    // A second menu of the same name is held by its own call only.
    expect(unheld(`document.body.append(menu);\n${held}`)).toEqual(['menu']);
  });
});
