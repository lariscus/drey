/**
 * The rail's two groups (req-741, owner 2026-12-06): the stylesheet is held to what the fit presumes
 * (`src/app/rail/rail-layout.ts`, whose own spec holds the same numbers), so a changed button, gap or margin that
 * would fold the wrong item fails here and not on screen. The switchers sit in the title bar's tab group turned
 * upright: the same surface, padding, gap and radius as the view tabs. Reads the stylesheets from disk, in the manner
 * of `transcript-css.spec.ts`; a base stylesheet is read from here and not beside it because the Angular suite has no
 * file access. Lives under `shared/` for the Node runner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');
const rail = sheet('src/app/rail/rail.css');
const tabs = sheet('src/app/titlebar/view-switcher.css');

/** The rules of a stylesheet with its comments blanked: each selector with its declarations. */
function rules(css: string): { readonly selector: string; readonly body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    out.push({ selector: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! });
  }
  return out;
}

/** The declarations of the last rule whose selector is exactly `selector`: the cascade's. */
function rule(selector: string, css: string): string {
  return rules(css).filter((entry) => entry.selector === selector).at(-1)?.body ?? '';
}

const declaration = (property: string, body: string): string | undefined => new RegExp(`(?:^|\\s)${property}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

/** A `border` the rule draws: any but a reset to `0` or `none` (a radius is no line). */
const drawsBorder = (body: string): boolean =>
  [...body.matchAll(/(?<![\w-])(?:border|border-top|border-right|border-bottom|border-left)(?:-width|-style|-color)?:\s*([^;]+);/g)].some(
    (m) => !/^(0|none)$/.test(m[1]!.trim()),
  );

describe("the rail's two groups (req-741)", () => {
  it('draws a button 32 px with a 4 px gap in the column at the top: what the fit counts', () => {
    expect(declaration('width', rule('.rb', rail))).toBe('32px');
    expect(declaration('height', rule('.rb', rail))).toBe('32px');
    expect(declaration('gap', rule('.items', rail))).toBe('var(--space-1)');
  });

  it("draws the switchers in the title bar's tab group turned upright: the content surface, 2 px of padding, 2 px gaps and the control radius", () => {
    const group = rule('.views', rail);
    for (const property of ['padding', 'gap', 'border-radius', 'background']) {
      expect(declaration(property, group), property).toBe(declaration(property, rule('.vs-seg-group', tabs)));
    }
    expect(declaration('background', group)).toBe('var(--surface-content)');
    expect(declaration('padding', group)).toBe('2px');
    expect(declaration('gap', group)).toBe('2px');
  });

  it('keeps 8 px between the switchers and the foot', () => {
    expect(declaration('margin-bottom', rule('.views', rail))).toBe('var(--space-2)');
    expect(declaration('padding-top', rule('.foot', rail))).toBe('var(--space-1)');
  });

  it('draws no line between the groups: the rail paints its one line on its inner edge, and in its menus', () => {
    const lines = rules(rail).filter((entry) => (drawsBorder(entry.body) || entry.body.includes('--divider-faint')) && !entry.selector.startsWith('.ctx-'));
    expect(lines.map((entry) => entry.selector)).toEqual([':host::after']);
  });
});
