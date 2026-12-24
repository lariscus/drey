/**
 * The editor's column, the path's axis and the strip on demand (req-728): the stylesheets are held to the rules
 * the row built, so a width that drifts or a padding that moves the path off the column's edge fails here and
 * not on screen. Reads the stylesheets from disk, in the manner of `rail-css.spec.ts`; a base stylesheet is read
 * from here and not beside it because the Angular suite has no file access. Lives under `shared/` for the Node
 * runner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');
const base = sheet('src/styles.css');
const editor = sheet('src/app/editor/editor.css');
const toolbar = sheet('src/app/editor/markdown-toolbar.css');
const surface = sheet('libs/markdown-surface/src/editor-theme.ts');
const laneSource = sheet('libs/markdown-surface/src/review-lane.ts');
/** The lane's constants as `review-lane.ts` declares them (the library is not imported from `shared/`): its basis, the way the source builds it. */
const laneNumber = (name: string): number => Number(new RegExp(`const ${name} = (\\d+);`).exec(laneSource)?.[1]);
const LANE_EDGE = laneNumber('LANE_PX') - laneNumber('LANE_MARGIN_PX') - laneNumber('LANE_CARD_PX');
const LANE_SHARE = /const LANE_SHARE = '([^']+)'/.exec(laneSource)?.[1] ?? '';
const LANE_BASIS = `clamp(${laneNumber('LANE_PX') - LANE_EDGE}px, ${LANE_SHARE}, ${laneNumber('LANE_MARGIN_PX') + laneNumber('LANE_CARD_MAX_PX')}px)`;
const laneColumn = rule(":root[data-readable-line='on'] app-editor .cm-editor[data-review-lane]:not(.cm-code) .cm-content", base);

/** A CSS length expression (`calc`, `min`, `max`, `clamp`, `px`, `%`, `var`) in px, `%` taken of `percentOf`; the editor rules' own tiny subset. */
function evaluate(expression: string, percentOf: number, vars: Readonly<Record<string, string>>): number {
  let text = expression.replace(/\s+/g, ' ');
  for (let guard = 0; guard < 20 && text.includes('var('); guard++) {
    text = text.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_m, name: string, fallback: string | undefined) => vars[name] ?? fallback ?? '');
  }
  const js = text
    .replace(/([\d.]+)%/g, (_m, n: string) => `(${n}*W/100)`)
    .replace(/([\d.]+)px/g, '$1')
    .replace(/\bcalc\(/g, '(')
    .replace(/\bclamp\(/g, 'clamp(')
    .replace(/\bmax\(/g, 'max(')
    .replace(/\bmin\(/g, 'min(');
  const clamp = (a: number, b: number, c: number): number => Math.min(Math.max(a, b), c);
  return new Function('W', 'clamp', 'max', 'min', `return (${js});`)(percentOf, clamp, Math.max, Math.min) as number;
}

/** The rules of a stylesheet with its comments blanked: each selector with its declarations. */
function rules(css: string): { readonly selector: string; readonly body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]*;/g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! });
  }
  return out;
}

/** The declarations of the last rule whose selector is exactly `selector`: the cascade's. */
function rule(selector: string, css: string): string {
  return rules(css).filter((entry) => entry.selector === selector).at(-1)?.body ?? '';
}

const declaration = (property: string, body: string): string | undefined =>
  new RegExp(`(?:^|\\s)${property}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

describe("the editor's column, the path's axis and the strip (req-728)", () => {
  it('keeps the text column of a note at 37.5em, centred, inside its own padding, and never caps a code tab', () => {
    const column = rule(":root[data-readable-line='on'] app-editor .cm-editor:not(.cm-code) .cm-content", base);
    expect(declaration('--readable-column', column)).toBe('37.5em');
    expect(declaration('--readable-w', column)).toBe('calc(var(--readable-column) + 2 * var(--readable-pad, 24px))');
    expect(declaration('max-width', column)).toBe('var(--readable-w)');
    expect(declaration('margin-inline', column)).toBe('auto');
    // That padding is the surface's own: the library gives the column 24 px on each side, outside the 37.5em of text.
    expect(surface).toMatch(/'\.cm-content':\s*\{\s*padding:\s*'26px 24px 32px'\s*\}/);
    // A code tab (`cm-code`, `source-mode.ts`) is no readable column: no rule of the note editor's caps it.
    const capping = rules(base).filter((entry) => entry.selector.includes('app-editor') && /max-width/.test(entry.body) && entry.selector.includes('.cm-content'));
    expect(capping.every((entry) => entry.selector.includes(':not(.cm-code)'))).toBe(true);
  });

  it('gives a plugin\'s Markdown document the same column, and the chat 80 characters', () => {
    const documents = rule(
      ":root[data-readable-line='on'] .plugin-markdown-document .cm-content",
      base,
    );
    expect(declaration('max-width', documents)).toBe('calc(37.5em + 2 * var(--readable-pad, 24px))');
    // The chat's column and its composer both read one property; the setting only narrows it (req-761).
    expect(declaration('--chat-column-max', rule(":root[data-readable-line='on']", base))).toBe('80ch');
    // No rule measures the note editor's column in characters any more.
    expect(rules(base).filter((entry) => entry.selector.includes('app-editor') && entry.body.includes('80ch'))).toEqual([]);
  });

  it("starts the path on the text column's left edge: a spacer of the measured inset, which gives way down to the pane's 16 px", () => {
    const spacer = rule('.chrome:not(.chrome-lines)::before', editor);
    expect(declaration('content', spacer)).toBe("''");
    // Shrinks a thousand times as fast as the path: it leaves the column's edge before the path is cut.
    expect(declaration('flex', spacer)).toBe('0 1000000000 var(--path-inset, 16px)');
    // D-113: then the path is cut, then the toolbar's buttons move into the menu, and the notices are cut last.
    expect(declaration('flex', rule('.path', editor))).toBe('0 1000000 auto');
    expect(declaration('flex', rule(':host(.fill)', toolbar))).toBe('1 1000 auto');
    expect(['.external-note', '.disk-changed'].map((notice) => declaration('flex', rule(notice, editor)))).toEqual(['0 1 auto', '0 1 auto']);
    expect(declaration('min-width', spacer)).toBe('16px');
    expect(declaration('margin-right', spacer)).toBe('-2px'); // the row's gap is no part of the inset
    // The bar keeps no left padding of its own: the spacer is the path's whole distance from the edge.
    expect(declaration('padding', rule('.chrome', editor))).toBe('0 var(--space-2) 0 0');
  });

  it("keeps the document's actions and … at the pane's right edge with the strip hidden: the toolbar and its empty strip fill what the path leaves", () => {
    expect(declaration('flex', rule(':host(.fill)', toolbar))).toBe('1 1000 auto');
    const strip = rule(':host(.fill) .strip', toolbar);
    expect(declaration('flex', strip)).toBe('1 1 auto');
    expect(declaration('width', strip)).toBe('var(--strip-basis, 0px)'); // hidden it asks for nothing and still grows
    expect(declaration('justify-content', strip)).toBe('flex-end');
    expect(declaration('display', rule(':host(.fill) .strip:empty', toolbar))).toBe('flex');
    expect(declaration('flex', rule('.actions', editor))).toBe('none');
  });

  it('docks the review lane to the centred column (D-292, variant A): a no-grow flex item after the text with no margin of its own', () => {
    const lane = /'\.cm-review-lane':\s*\{([\s\S]*?)\n {2}\},/.exec(laneSource)?.[1] ?? '';
    expect(lane).toMatch(/flex:\s*`0 0 \$\{LANE_BASIS\}`/);
    expect(lane).not.toMatch(/margin/);
    expect(laneSource).toMatch(/'&\[data-review-lane\]':\s*\{\s*'--lane-w':\s*LANE_BASIS\s*\}/);
    expect(laneSource).toMatch(/const STRIP_PX = 10;/); // `--lane-strip` mirrors it
    expect(declaration('--lane-strip', laneColumn)).toBe('10px');
  });

  describe('where the column stands with the lane (the rule evaluated, a window of W px)', () => {
    const GUTTER = 18;
    const STRIP = 10;
    const COLUMN = 768; // 720 + 2 * 24
    /** The lane's basis as `LANE_BASIS` says it, for a scroller of `w` px. */
    const laneBasis = (w: number): number => evaluate(LANE_BASIS, w, {});
    /** The column's left offset from the scroller's left edge, gutter included; `lane` false: the margins `auto` share the free space. */
    function columnLeft(window: number, lane: boolean): number {
      if (!lane) {
        return GUTTER + Math.max(0, (window - GUTTER - COLUMN) / 2);
      }
      const w = window - STRIP; // the scroller's own right margin while the lane stands
      const vars = { '--lane-w': LANE_BASIS, '--readable-w': `${COLUMN}px`, '--lane-gutter': `${GUTTER}px`, '--lane-strip': `${STRIP}px` };
      return GUTTER + evaluate(declaration('margin-left', laneColumn)!, w, vars);
    }

    it('is the rule with the lane standing, and its right margin zero', () => {
      expect(declaration('margin-right', laneColumn)).toBe('0');
      expect(declaration('margin-left', laneColumn)).toContain('var(--lane-w)');
    });

    it('does not move the column when the lane opens, where the free space right of it holds the lane', () => {
      for (const window of [2400, 3000, 3840]) {
        expect(columnLeft(window, true)).toBeCloseTo(columnLeft(window, false), 5);
        const right = window - STRIP - (columnLeft(window, true) + COLUMN);
        expect(right).toBeGreaterThanOrEqual(laneBasis(window - STRIP) - 1e-6); // the lane stands in the free space
      }
    });

    it('moves the column left by exactly what is missing on a medium window', () => {
      for (const window of [1500, 1800, 2000]) {
        const w = window - STRIP;
        expect(columnLeft(window, true)).toBeLessThan(columnLeft(window, false));
        // Column and lane end at the scroller's right edge.
        expect(columnLeft(window, true) + COLUMN + laneBasis(w)).toBeCloseTo(w, 5);
      }
    });

    it('leaves a narrow window to the flex row: no margin, the text takes what is left beside the lane', () => {
      for (const window of [600, 900, 1100]) {
        expect(columnLeft(window, true)).toBe(GUTTER);
      }
    });
  });

  it('draws an icon button of the strip as wide as the overflow counts it (`ICON_WIDTH`, 28 px): a narrower count clips the first button of a pinned strip (D-113)', () => {
    const tokens = rules(base).find((entry) => entry.selector === ':root')?.body ?? '';
    expect(declaration('--icon-btn', tokens)).toBe('28px');
    expect(declaration('width', rule('.icon-btn', base))).toBe('var(--icon-btn)');
    // The strip's buttons take the global class and no width of their own.
    expect(rules(toolbar).filter((entry) => /^\.strip .*\.icon-btn|^\.tb-btn/.test(entry.selector) && declaration('width', entry.body) !== undefined)).toEqual([]);
  });
});
