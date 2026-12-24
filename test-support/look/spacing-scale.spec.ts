/**
 * Spacing guard (req-729): the chrome's padding, margin and gap sit on the 4 px
 * grid, written as `--space-1` ... `--space-7` (4, 8, 12, 16, 24, 32, 48 px, defined in `src/styles.css`). A literal
 * value that is on the list fails here wherever it appears; a value that is off it (6px, 10px, 5.2px, a negative
 * margin, a pixel inside `calc()`) is not rounded -- a rename never changes a pixel, a rounding would -- and stays
 * in `spacing-baseline.json`, counted per file. The baseline only shrinks: a file may not exceed its count, and a file
 * that has fewer must say so (`SPACING_BASELINE_WRITE=1 npm run test:plugin -- spacing-scale` rewrites the file, and
 * refuses to when any count grew). What is read and what is counted: `spacing-scan.ts`. Read here: every `.css` and
 * `.ts` of `src/` and `plugins/`, and since req-730 of `apps/` and `libs/mission-ui/` -- Mission Control, the phone
 * pages and the Service window, which define the same seven tokens in their own sheets (specs excepted). A line that has to differ says why in a `/* guard: ... *\/` comment.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { filesIn } from './files';
import { table } from './lists';
import { countSpacing, spacingHitsOf } from './spacing-scan';

const BASELINE_FILE = 'test-support/look/spacing-baseline.json';

/** `[offList, onList]` per file; the on-list count is only ever above 0 for an area waiting for its migration. */
type Baseline = Record<string, readonly [number, number]>;

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline;
const counts = new Map<string, readonly [number, number]>();
for (const file of filesIn(['src', 'plugins', 'apps', 'libs/mission-ui'], /\.(css|ts)$/)) {
  const { offList, onList } = countSpacing(readFileSync(file, 'utf8'));
  if (offList + onList > 0) {
    counts.set(file, [offList, onList]);
  }
}

describe('padding, margin and gap sit on the 4 px grid (req-729)', () => {
  it('defines the seven steps in every token sheet (req-730)', () => {
    for (const file of Object.keys(table('sheets'))) {
      const sheet = readFileSync(file, 'utf8');
      for (const [index, px] of [4, 8, 12, 16, 24, 32, 48].entries()) {
        expect(sheet, file).toMatch(new RegExp(`--space-${index + 1}:\\s*${px}px;`));
      }
      expect(sheet, file).not.toMatch(/--space-8:/);
    }
  });

  it('no file has more literal values than its baseline, and none has a literal that is on the list unless its area is waiting', () => {
    const bad: string[] = [];
    for (const [file, [offList, onList]] of counts) {
      const [allowedOff, allowedOn] = baseline[file] ?? [0, 0];
      if (onList > allowedOn) {
        const lines = spacingHitsOf(readFileSync(file, 'utf8'))
          .filter((hit) => hit.onList)
          .map((hit) => `${hit.line}: ${hit.text}`);
        bad.push(`${file}: ${onList} literal values on the list (use var(--space-N)), at ${lines.join(', ')}`);
      }
      if (offList > allowedOff) {
        bad.push(`${file}: ${offList} literal values off the list, the baseline allows ${allowedOff}; use a token, or keep the old value and say why in a guard: comment`);
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);

  it('the baseline only shrinks: every count in it is still the file\'s count', () => {
    const stale: string[] = [];
    for (const [file, [off, on]] of Object.entries(baseline)) {
      const now = counts.get(file) ?? [0, 0];
      if (now[0] !== off || now[1] !== on) {
        stale.push(`${file}: baseline [${off}, ${on}], now [${now[0]}, ${now[1]}]`);
      }
    }
    const write = process.env['SPACING_BASELINE_WRITE'];
    if (write === '1' || (write === 'init' && Object.keys(baseline).length === 0)) {
      const grew = [...counts].filter(([file, [off, on]]) => off > (baseline[file]?.[0] ?? 0) || on > (baseline[file]?.[1] ?? 0));
      expect(write === 'init' ? [] : grew.map(([file]) => file)).toEqual([]);
      const next: Baseline = {};
      for (const [file, value] of [...counts].sort(([a], [b]) => (a < b ? -1 : 1))) {
        next[file] = value;
      }
      writeFileSync(BASELINE_FILE, `${JSON.stringify(next, null, 2)}\n`);
      return;
    }
    expect(stale).toEqual([]);
  });
});

describe('what the guard reads (spacing-scan)', () => {
  it('fails on a seeded literal on the list, and passes its token', () => {
    expect(countSpacing('.a { padding: 8px; }')).toEqual({ onList: 1, offList: 0 });
    expect(countSpacing('.a { margin: 0 12px 4px 0; gap: 48px }')).toEqual({ onList: 3, offList: 0 });
    expect(countSpacing('.a { padding: var(--space-2) 0 var(--space-3); gap: var(--space-1); }')).toEqual({ onList: 0, offList: 0 });
  });

  it('counts a value off the list as off, and a shorthand per component', () => {
    expect(countSpacing('.a { padding: 6px 8px 10px; }')).toEqual({ onList: 1, offList: 2 });
    expect(countSpacing('.a { padding: 5.2px 11.7px; }')).toEqual({ onList: 0, offList: 2 });
    expect(countSpacing('.a { row-gap: 2px; column-gap: 16px; }')).toEqual({ onList: 1, offList: 1 });
  });

  it('counts a negative margin and a pixel inside calc() or a var() fallback as off the list', () => {
    expect(countSpacing('.a { margin: -4px 0 0 -8px; }')).toEqual({ onList: 0, offList: 2 });
    expect(countSpacing('.a { padding: calc(100% - 8px) 0; }')).toEqual({ onList: 0, offList: 1 });
    expect(countSpacing('.a { padding: calc(20px * var(--s, 1)); margin: var(--m, 8px); }')).toEqual({ onList: 0, offList: 2 });
  });

  it('lets zero, auto, relative units, var() and the other properties pass', () => {
    expect(countSpacing('.a { margin: 0 auto; padding: 0px; padding-top: 1em; margin-left: 50%; padding-top: 12vh; }')).toEqual({ onList: 0, offList: 0 });
    expect(countSpacing('.a { padding: var(--pad); inset: 8px; scroll-padding: 8px; top: 12px; width: 16px; }')).toEqual({ onList: 0, offList: 0 });
    expect(countSpacing("const s = { padding: '8px', gap: '6px' };")).toEqual({ onList: 0, offList: 0 });
  });

  it('does not read a comment or a line with a guard: comment', () => {
    expect(countSpacing('/* padding: 8px; */\n.a { color: red; } // padding: 6px;')).toEqual({ onList: 0, offList: 0 });
    expect(countSpacing('.a { padding: 8px; /* guard: the picture\'s own gutter */ }')).toEqual({ onList: 0, offList: 0 });
  });

  it('works on files with Windows line ends and reports the line', () => {
    const hits = spacingHitsOf('.a {\r\n  color: red;\r\n  padding: 4px;\r\n}\r\n');
    expect(hits).toEqual([{ line: 3, text: '4px', onList: true }]);
  });
});
