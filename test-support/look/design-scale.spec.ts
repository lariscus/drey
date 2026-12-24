/**
 * Design-scale guard (E12-7, canvas decision 2026-11-04; the radius scale rewritten for req-727, the polish pass):
 * the desk -- the base (`src/`), the plugins (`plugins/`) and their inline styles -- draws every corner with the three
 * radius tokens of `src/styles.css`, named by role: chip 4 / control 6 / card 10 (a card and what floats). Beside them
 * only a circle (`50%`), a pill (`99px`, `999px`) and a square corner (`0`, `inherit`) exist; the legacy steps (xs, sm,
 * md, lg, tab, dialog) are folded into the three and named nowhere in the desk or in the shared editor library. Mission
 * Control (the `@mission-ui` lib and the app) and the Service window take the same three since req-730 (the old Mission
 * Control scale chip 4 / control 8 / dialog 16 is gone, `--radius-dialog` named nowhere). No font-size below the type floor (13 px on Mission Control; 12 px on the desktop
 * tickets surfaces and the base transcript, where only dense list metadata goes that low); a size below the floor that
 * an accepted board draws carries the comment `below the floor: board <id> draws …` on its line (req-271: board 7e v2's
 * initials at 10 and 9 px). The Anthrazit attention pastels exist in the token blocks. Which folder has which floor: `lists.ts`.
 */
import { describe, expect, it } from 'vitest';
import { filesIn, linesThat, textOf } from './files';
import { table } from './lists';

const EVERYWHERE = ['src', 'plugins', 'libs', 'apps'];
const STYLES = filesIn(EVERYWHERE, /\.css$/);
/** The desk's TypeScript: style objects of components and style strings of plain-DOM surfaces. */
const DESK_CODE = filesIn(['src', 'plugins', 'libs/board-surface/src'], /\.ts$/);
/** The three role tokens of the desk; beside them only a square corner, a circle and a pill. */
const DESK_RADIUS = /^(0|50%|inherit|99px|999px|var\(--radius-(chip|control|card)\))$/;
const LEGACY_RADIUS = /var\(--radius(-(xs|sm|md|lg|tab|dialog))?\)/;
const RADIUS_DECLARATION = /(?<![\w-])border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*([^;}]+)/g;

function radiusViolations(files: string[], allowed: RegExp): string[] {
  const out: string[] = [];
  for (const file of files) {
    const css = textOf(file);
    for (const m of css.matchAll(RADIUS_DECLARATION)) {
      const parts = m[1]!.trim().split(/\s+(?![^()]*\))/);
      if (!parts.every((p) => allowed.test(p))) {
        out.push(`${file}: ${m[0]}`);
      }
    }
  }
  return out;
}

/** The corner radii written in TypeScript: a style string's `border-radius: …` and a style object's `borderRadius: '…'`. */
function codeRadii(file: string): string[] {
  const out: string[] = [];
  const text = textOf(file);
  // Most files name no corner at all; one search over the file keeps the walk over thousands of files short.
  if (!/radius/i.test(text)) {
    return out;
  }
  text
    .split(/\r?\n/)
    .forEach((line) => {
      if (/guard:/.test(line)) {
        return;
      }
      for (const m of line.matchAll(/(?:[bB]order(?:-?top|-?bottom)?-?(?:left|right)?-?[Rr]adius)\s*[:=]\s*(['"]?)([^;'"}]+)\1/g)) {
        out.push(m[2]!.trim());
      }
    });
  return out;
}

function fontViolations(files: string[], floorPx: number): string[] {
  const out: string[] = [];
  for (const file of files) {
    const css = textOf(file);
    for (const m of css.matchAll(/font-size\s*:\s*(?:calc\()?(\d*\.?\d+)(px|rem)[^;\n]*;?([^\n]*)/g)) {
      const px = m[2] === 'rem' ? parseFloat(m[1]!) * 16 : parseFloat(m[1]!);
      // An accepted board that draws a size below the floor says so on the line (req-271: board 7e v2's initials).
      if (px < floorPx && !/\/\* below the floor: board [0-9a-z]+ v?[0-9]* draws /.test(m[3] ?? '')) {
        out.push(`${file}: ${m[0]}`);
      }
    }
  }
  return out;
}

describe('the Anthrazit design scales', () => {
  it('every stylesheet draws its corners with the three radius tokens, a circle, a pill or a square corner (req-727, req-730)', () => {
    expect(radiusViolations(STYLES, DESK_RADIUS)).toEqual([]);
  });

  it('the inline styles of the base and the plugins name the same tokens', () => {
    const bad: string[] = [];
    for (const file of DESK_CODE) {
      for (const value of codeRadii(file)) {
        if (!value.split(/\s+/).every((part) => DESK_RADIUS.test(part))) {
          bad.push(`${file}: ${value}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000); // it reads every TypeScript file of the desk

  it('the legacy radius steps are folded: named nowhere in the desk, the editor library or a template (req-727)', () => {
    expect(linesThat(filesIn(EVERYWHERE, /\.(css|ts|html)$/), (line) => LEGACY_RADIUS.test(line))).toEqual([]);
  }, 30_000);

  it('no folder with a type floor has a font-size below it: 13 px on Mission Control, 12 px on the desk', () => {
    for (const [folder, floor] of Object.entries(table('smallest'))) {
      const files = filesIn([folder], /\.css$/);
      expect(files.length, folder).toBeGreaterThan(0);
      expect(fontViolations(files, floor)).toEqual([]);
    }
  });

  it('every token sheet defines the three radii and no other, and the attention pastels where it has them', () => {
    for (const [file, { pastels }] of Object.entries(table('sheets'))) {
      const sheet = textOf(file);
      // Three steps by role: the legacy steps are gone from the sheet, not only unused.
      expect([...sheet.matchAll(/(?<![\w-])(--radius[\w-]*)\s*:\s*([^;]+);/g)].map((m) => `${m[1]} ${m[2]}`), file).toEqual(['--radius-chip 4px', '--radius-control 6px', '--radius-card 10px']);
      if (pastels) {
        expect(sheet, file).toMatch(/--accent-peach:\s*#f2cfae/);
        expect(sheet, file).toMatch(/--accent-pink:\s*#f2d3e2/);
        expect(sheet, file).toMatch(/--accent-mint:\s*#bfe3cd/);
      }
    }
  });
});
