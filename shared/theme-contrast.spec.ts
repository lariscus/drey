/**
 * The theme contrast guard (req-500): Drey ships two modes, Dark (`:root` of
 * `src/styles.css`) and Light (`:root[data-theme='light']`). This spec reads the real tokens from the
 * stylesheet, resolves `var()` and `color-mix()` the way the browser does, and holds:
 *
 * - every text/background pair the app draws to WCAG 4.5:1 (the inks on chrome, content, field and the
 *   one fill; the chat inks on the user's block; the label on a filled accent; callout titles on their
 *   fill; file-status inks; the outcome inks of a result line);
 * - every syntax class to 4.5:1 on the editor and on a code block, comments included;
 * - the syntax classes apart from each other and from the body ink under normal vision and under the
 *   Machado 2009 simulation of protanopia, deuteranopia and tritanopia (OKLab distance);
 * - every accent preset, fitted to each mode by `accentForMode`, to a readable label and link.
 *
 * Washi (req-974) is a palette on Light: its block, `:root[data-palette='washi']`, is held to
 * every check and floor of Light, with its own accent and accent surfaces.
 *
 * Mission Control ships the same two modes under its own names; its pairs are held where it is.
 */
import { describe, expect, it } from 'vitest';
import { type Tokens, block as blockOf, colourIn, parseColor, sheetText } from '../test-support/look/colours';
import { ACCENT_PRESETS } from './app-config';
import {
  MODE_ACCENT,
  PALETTE_MODE,
  THEME_MODES,
  THEME_PALETTES,
  accentForMode,
  accentSurfaces,
  contrastRatio,
  themeAccent,
  type ThemeMode,
  type ThemePalette,
} from './theme-modes';

/** What the desktop can show: a mode, or a palette on a mode. */
type Look = ThemeMode | ThemePalette;
const LOOKS: readonly Look[] = [...THEME_MODES, ...THEME_PALETTES];
const paletteOf = (look: Look): ThemePalette | null => (THEME_PALETTES as readonly string[]).includes(look) ? (look as ThemePalette) : null;
const modeOf = (look: Look): ThemeMode => {
  const palette = paletteOf(look);
  return palette ? PALETTE_MODE[palette] : (look as ThemeMode);
};

const css = sheetText('src/styles.css');
/** The tints of *Changes* are the drawing's own (`libs/markdown-surface/src/changes/theme.ts`). */
const changesTheme = sheetText('libs/markdown-surface/src/changes/theme.ts');
const block = (selector: string): Tokens => blockOf(selector, css);

/** The selector of the block a look restates its colours in. */
const OWN_BLOCK: Record<Look, string> = {
  dark: ':root',
  light: ":root[data-theme='light']",
  washi: ":root[data-palette='washi']",
};

const DECLS: Record<Look, Map<string, string>> = {
  dark: block(':root'),
  light: new Map([...block(':root'), ...block(OWN_BLOCK.light)]),
  washi: new Map([...block(':root'), ...block(OWN_BLOCK.light), ...block(OWN_BLOCK.washi)]),
};

/** The default code set, Vivid (req-976): blocks laid over a look's own, in cascade order. */
const VIVID = ":root:not([data-code-colours='muted'])";
const VIVID_BLOCKS: Record<Look, readonly string[]> = {
  dark: [VIVID],
  light: [VIVID, `${VIVID}[data-theme='light']`],
  washi: [VIVID, `${VIVID}[data-theme='light']`, `${VIVID}[data-palette='washi']`],
};
const VIVID_DECLS: Record<Look, Map<string, string>> = {
  dark: new Map([...DECLS.dark, ...VIVID_BLOCKS.dark.flatMap((selector) => [...block(selector)])]),
  light: new Map([...DECLS.light, ...VIVID_BLOCKS.light.flatMap((selector) => [...block(selector)])]),
  washi: new Map([...DECLS.washi, ...VIVID_BLOCKS.washi.flatMap((selector) => [...block(selector)])]),
};

/** A desktop token in a mode or on a palette. */
const colour = (mode: Look, token: string, ground?: string, extra?: Map<string, string>): string =>
  colourIn(DECLS[mode], token, ground, extra);

/** The two code sets: Muted is the palette of the base blocks, Vivid the default laid over them. */
type CodeSet = 'muted' | 'vivid';
const CODE_SETS: readonly CodeSet[] = ['muted', 'vivid'];

/** A `--code-*` token of a set, in a mode or on a palette. */
const codeColour = (look: Look, set: CodeSet, token: string): string =>
  colourIn(set === 'vivid' ? VIVID_DECLS[look] : DECLS[look], token);


const CHROME = ['--bg-dock', '--bg-editor', '--bg-input', '--hover-bg'] as const;
const CODE_SURFACES = ['--bg-editor', '--bg-bar'] as const;

/** [text token, the surfaces it is drawn on]. */
const TEXT_PAIRS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['--text-heading', CHROME],
  ['--text-primary', CHROME],
  ['--text-2', CHROME],
  ['--text-3', CHROME],
  ['--text-4', CHROME],
  ['--text-faint', CHROME],
  ['--ink-dim', CHROME],
  ['--placeholder', ['--bg-input', '--bg-editor', '--bg-dock']],
  ['--accent-fg', CHROME],
  ['--accent-text', ['--bg-editor', '--bg-dock']],
  ['--path-muted', ['--bg-dock', '--bg-editor']],
  ['--gutter', ['--bg-editor']],
  ['--chat-fg', ['--bg-editor', '--bg-dock']],
  ['--chat-fg-strong', ['--bg-editor', '--bg-dock', '--chat-turn-bg']],
  ['--chat-fg-dim', ['--bg-editor', '--bg-dock']],
  ['--chat-muted', ['--bg-editor', '--bg-dock', '--chat-turn-bg']],
  ['--status-modified', CHROME],
  ['--needs-you', CHROME],
  ['--status-added', CHROME],
  ['--status-untracked', CHROME],
  ['--status-deleted', CHROME],
  ['--status-conflict', CHROME],
  // req-604: the outcome inks of a result line, also on a Settings card.
  ['--ink-success', [...CHROME, '--card-fill']],
  ['--ink-error', [...CHROME, '--card-fill']],
  // req-628: the role colours are text too (a warning line, an overdue date, a diff sign).
  ['--success', [...CHROME, '--card-fill']],
  ['--warning', [...CHROME, '--card-fill']],
  ['--danger', [...CHROME, '--card-fill']],
  ['--info', [...CHROME, '--card-fill']],
];

/**
 * req-628: the non-text marks — status dots, activity lights, the checked task box, today's pill —
 * stand at 3:1 against the surfaces they sit on (WCAG 1.4.11).
 */
const MARKS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['--accent', ['--bg-dock', '--bg-editor']],
  ['--toggle-on', CHROME],
  ['--success', ['--bg-dock', '--bg-editor']],
  ['--danger', ['--bg-dock', '--bg-editor']],
  ['--needs-you', ['--bg-dock', '--bg-editor']],
  ['--warning-mark', ['--bg-dock', '--bg-editor']],
];

/**
 * The owner's ruling (2026-11-27, req-628): Light's warning light is the bright yellow without a ring,
 * below 3:1 on the light surfaces; a darker yellow read as dirty. Its floor here keeps it from
 * fading further.
 */
const MARK_EXCEPTIONS: Partial<Record<Look, Record<string, number>>> = { light: { '--warning-mark': 1.5 } };

/**
 * req-723: how far a surface stands from its neighbour (WCAG ratio). Text was guarded, the surfaces were not, and Dark's
 * steps — level with Light's on paper — read weaker: near black a display's curve decides (at gamma 2.4 a 1.07 step
 * shrinks to 1.05 while Light's grows), and bright text lifts the dark tones together. Dark therefore holds wider steps;
 * Light's floors are its values of 2026-12-04, so they cannot erode.
 */
const SURFACE_STEPS: Record<ThemeMode, { readonly chrome: number; readonly fill: number; readonly strong: number }> = {
  dark: { chrome: 1.14, fill: 1.18, strong: 1.15 },
  light: { chrome: 1.07, fill: 1.1, strong: 1.08 },
};

/** The pressed fill's step above the strong hover fill (a contrast ratio, as `SURFACE_STEPS`). */
const PRESS_STEP: Record<ThemeMode, number> = { dark: 1.1, light: 1.06 };

const CALLOUTS = ['note', 'tip', 'important', 'warning', 'caution', 'question', 'example'];
const SYNTAX = ['keyword', 'string', 'number', 'function', 'type', 'property', 'tag', 'operator', 'comment'];
/** Every `--code-*` class of a set: the nine, the four aliases and the eight roles of req-976. */
const CODE_TOKENS = [
  ...SYNTAX, 'constant', 'variable', 'regex', 'punctuation',
  'control', 'doc-comment', 'builtin', 'interface', 'field', 'parameter', 'namespace', 'attribute',
];
const ALIASES: Record<string, string> = {
  constant: 'var(--code-number)',
  variable: 'var(--text-2)',
  regex: 'var(--code-string)',
  punctuation: 'var(--code-operator)',
};

// ---- colour-vision simulation (Machado, Oliveira & Fernandes 2009, severity 1) in linear RGB, OKLab out ----
const CVD: Record<string, readonly (readonly number[])[] | null> = {
  normal: null,
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

function oklab(hex: string, vision: string): [number, number, number] {
  const c = parseColor(hex);
  let lin = [c[0], c[1], c[2]].map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  const m = CVD[vision];
  if (m) {
    lin = m.map((row) => Math.min(1, Math.max(0, row[0]! * lin[0]! + row[1]! * lin[1]! + row[2]! * lin[2]!)));
  }
  const [r, g, b] = lin as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s,
  ];
}

/** Below about 0.04 two colours read as one; the Light palette's tightest pair is 0.038 (audit § 7). */
const MIN_SEPARATION: Record<string, number> = { normal: 0.06, protanopia: 0.035, deuteranopia: 0.035, tritanopia: 0.035 };

describe('theme contrast (req-500)', () => {
  for (const look of LOOKS) {
    const mode = modeOf(look);
    const palette = paletteOf(look);
    describe(look, () => {
      it('draws every text token at 4.5:1 or better on the surfaces it sits on', () => {
        for (const [text, grounds] of TEXT_PAIRS) {
          for (const ground of grounds) {
            const bg = colour(look, ground);
            const ratio = contrastRatio(colour(look, text, ground), bg);
            expect(ratio, `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it('draws the label of a filled accent at 4.5:1 or better', () => {
        expect(contrastRatio(colour(look, '--on-accent'), colour(look, '--accent'))).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colour(look, '--accent-contrast'), colour(look, '--accent'))).toBeGreaterThanOrEqual(4.5);
      });

      it('stands every coloured mark at 3:1 or better on its surfaces (WCAG 1.4.11, req-628)', () => {
        for (const [mark, grounds] of MARKS) {
          const floor = MARK_EXCEPTIONS[look]?.[mark] ?? 3;
          for (const ground of grounds) {
            expect(contrastRatio(colour(look, mark), colour(look, ground)), `${mark} on ${ground}`).toBeGreaterThanOrEqual(floor);
          }
        }
      });

      it("draws the check on a done task's filled box and today's digit on its pill at 4.5:1 (req-628)", () => {
        expect(contrastRatio(colour(look, '--on-role'), colour(look, '--success')), 'check on --success').toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colour(look, '--on-accent'), colour(look, '--accent')), 'digit on --accent').toBeGreaterThanOrEqual(4.5);
      });

      it('reads the diff signs at 4.5:1 on their tinted rows (req-628)', () => {
        for (const [sign, tint] of [['--success', '--diff-add-bg'], ['--danger', '--diff-del-bg']] as const) {
          const row = colour(look, tint, '--bg-editor');
          expect(contrastRatio(colour(look, sign), row), `${sign} on ${tint}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(colour(look, '--text-2'), row), `--text-2 on ${tint}`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('reads the old and the new text of a changed note at 4.5:1 on their tints, the signs and the labels too', () => {
        const tints = new Map(['OLD_TINT', 'NEW_TINT'].map((name) => [`--${name}`, new RegExp(`${name} = '([^']+)'`).exec(changesTheme)![1]!]));
        const on = (ink: string, tint: string): number => contrastRatio(colour(look, ink), colour(look, tint, '--bg-editor', tints));
        const pairs = [
          ['--OLD_TINT', ['--text-3', '--text-4', '--danger', '--accent-fg']],
          ['--NEW_TINT', ['--text-primary', '--text-4', '--success', '--accent-fg']],
        ] as const;
        const low = pairs.flatMap(([tint, inks]) => inks.map((ink) => [`${ink} on ${tint}`, on(ink, tint)] as const)).filter(([, ratio]) => ratio < 4.5);
        expect(low).toEqual([]);
        for (const ink of ['--danger', '--success']) {
          expect(contrastRatio(colour(look, ink), colour(look, '--bg-editor')), `${ink} in the line`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('draws every callout title at 4.5:1 or better on its fill', () => {
        for (const name of CALLOUTS) {
          const fill = colour(look, '--callout-fill', '--bg-editor');
          expect(contrastRatio(colour(look, `--callout-${name}`), fill), name).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('keeps the field border at 3:1 against the surfaces (WCAG 1.4.11)', () => {
        for (const ground of ['--bg-dock', '--bg-editor', '--bg-input']) {
          expect(contrastRatio(colour(look, '--field-border'), colour(look, ground)), ground).toBeGreaterThanOrEqual(3);
        }
      });

      it('keeps the writing mark, the muted accent, at 3:1 on the chrome, the content and the fill (req-775, req-796)', () => {
        for (const ground of ['--bg-dock', '--bg-editor', '--surface-content', '--fill']) {
          expect(contrastRatio(colour(look, '--accent-muted'), colour(look, ground)), ground).toBeGreaterThanOrEqual(3);
        }
      });

      it('holds the surfaces apart: the page from the chrome, the chrome from the fill, the fill from its stronger step (req-723)', () => {
        const floor = SURFACE_STEPS[mode];
        const step = (a: string, b: string): number => contrastRatio(colour(look, a), colour(look, b));
        expect(step('--surface-content', '--surface-chrome'), 'content / chrome').toBeGreaterThanOrEqual(floor.chrome);
        expect(step('--surface-chrome', '--fill'), 'chrome / fill').toBeGreaterThanOrEqual(floor.fill);
        expect(step('--surface-content', '--fill'), 'content / fill').toBeGreaterThanOrEqual(floor.chrome * floor.fill);
        expect(step('--fill', '--hover-bg-strong'), 'fill / strong fill').toBeGreaterThanOrEqual(floor.strong);
      });

      it('reads a board at 4.5:1 on its lane and on its card, and holds the three surfaces apart (req-891, ADR-0134)', () => {
        // The lane's head, a card's title and line, a frame's head, the filter field's text, the count; the pressed filter on the fill.
        for (const text of ['--text-heading', '--text-2', '--text-4']) {
          for (const ground of ['--board-lane', '--board-card', '--surface-content', '--fill']) {
            expect(contrastRatio(colour(look, text), colour(look, ground)), `${text} on ${ground}`).toBeGreaterThanOrEqual(4.5);
          }
        }
        const step = (a: string, b: string): number => contrastRatio(colour(look, a), colour(look, b));
        // The lane stands off the tab's surface as the chrome does; the card one step above the lane (in Light its edge helps).
        expect(step('--surface-content', '--board-lane'), 'content / lane').toBeGreaterThanOrEqual(SURFACE_STEPS[mode].chrome);
        expect(step('--board-lane', '--board-card'), 'lane / card').toBeGreaterThanOrEqual(1.1);
        // Never the tab colour: a card that took it would look like a window.
        expect(colour(look, '--board-card')).not.toEqual(colour(look, '--surface-content'));
      });

      it('holds the pressed fill a step above the strong hover fill, and reads a pressed control on it and on the pressed accent at 4.5:1 (req-731)', () => {
        const step = (a: string, b: string): number => contrastRatio(colour(look, a), colour(look, b));
        expect(step('--hover-bg-strong', '--press-bg'), 'strong fill / pressed fill').toBeGreaterThanOrEqual(PRESS_STEP[mode]);
        expect(step('--fill', '--press-bg'), 'fill / pressed fill').toBeGreaterThan(step('--fill', '--hover-bg-strong'));
        for (const ink of ['--text-heading', '--text-primary', '--text-2', '--text-3']) {
          expect(step(ink, '--press-bg'), `${ink} on the pressed fill`).toBeGreaterThanOrEqual(4.5);
        }
        expect(step('--accent-contrast', '--accent-press'), 'label on the pressed accent').toBeGreaterThanOrEqual(4.5);
        expect(step('--on-accent', '--accent-press'), 'button label on the pressed accent').toBeGreaterThanOrEqual(4.5);
        expect(step('--accent-contrast', '--accent-hover'), 'label on the hovered accent').toBeGreaterThanOrEqual(4.5);
      });

      it('reads a hovered danger entry on the strong hover fill at 4.5:1: the one danger ink, --danger (req-731, D-170)', () => {
        expect(contrastRatio(colour(look, '--danger'), colour(look, '--hover-bg-strong'))).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colour(look, '--danger'), colour(look, '--hover-bg'))).toBeGreaterThanOrEqual(4.5);
      });

      it('draws the separator line visibly but quietly: 1.4:1 to 2:1 on both surfaces, 1.25:1 on the fill (req-592)', () => {
        const line = colour(look, '--divider-faint');
        for (const ground of ['--surface-chrome', '--surface-content']) {
          const ratio = contrastRatio(line, colour(look, ground));
          expect(ratio, `--divider-faint on ${ground}`).toBeGreaterThanOrEqual(1.4);
          expect(ratio, `--divider-faint on ${ground}`).toBeLessThanOrEqual(2);
        }
        expect(contrastRatio(line, colour(look, '--fill')), '--divider-faint on --fill').toBeGreaterThanOrEqual(1.25);
      });

      it('gives each of the nine syntax classes a literal colour and folds the other four in', () => {
        const own = block(OWN_BLOCK[look]);
        for (const name of SYNTAX) {
          expect(own.get(`--code-${name}`), name).toMatch(/^#[0-9a-f]{6}$/);
        }
        for (const [name, alias] of Object.entries(ALIASES)) {
          expect(DECLS[look].get(`--code-${name}`), name).toBe(alias);
        }
      });

      it('reads every syntax class at 4.5:1 or better on the editor and on a code block', () => {
        for (const name of SYNTAX) {
          for (const ground of CODE_SURFACES) {
            const ratio = contrastRatio(colour(look, `--code-${name}`), colour(look, ground));
            expect(ratio, `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it('reads every code role of both sets at 4.5:1 or better on the editor and on a code block', () => {
        for (const set of CODE_SETS) {
          for (const name of CODE_TOKENS) {
            for (const ground of CODE_SURFACES) {
              const ratio = contrastRatio(codeColour(look, set, `--code-${name}`), colour(look, ground));
              expect(ratio, `${set} ${name} on ${ground}`).toBeGreaterThanOrEqual(4.5);
            }
          }
        }
      });

      it('reads every terminal ANSI colour at 4.5:1 on the terminal background, the background slots aside (req-601b)', () => {
        // Programs paint ANSI 0 (black) as a background in Dark and ANSI 7 / 15 (white) in Light.
        const backgrounds = mode === 'dark' ? [0] : [7, 15];
        const own = block(OWN_BLOCK[look]);
        for (let index = 0; index < 16; index++) {
          expect(own.get(`--term-ansi-${index}`), `--term-ansi-${index}`).toMatch(/^#[0-9a-f]{6}$/);
          if (backgrounds.includes(index)) {
            continue;
          }
          const ratio = contrastRatio(colour(look, `--term-ansi-${index}`), colour(look, '--surface-content'));
          expect(ratio, `--term-ansi-${index} on --surface-content`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('keeps the syntax classes apart, also under colour-vision deficiency', () => {
        // The two neutrals (operator, comment) are greys by design; the chromatic seven and the body ink
        // must stay apart.
        const named = [...SYNTAX.filter((n) => n !== 'operator' && n !== 'comment').map((n) => [n, colour(look, `--code-${n}`)] as const), ['body', colour(look, '--text-2')] as const];
        for (const [vision, floor] of Object.entries(MIN_SEPARATION)) {
          for (let i = 0; i < named.length; i++) {
            for (let j = i + 1; j < named.length; j++) {
              const [a, b] = [oklab(named[i]![1], vision), oklab(named[j]![1], vision)];
              const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
              expect(d, `${vision}: ${named[i]![0]} / ${named[j]![0]}`).toBeGreaterThanOrEqual(floor);
            }
          }
        }
      });

      it('names the accent surfaces accentForMode fits against', () => {
        expect(colour(look, '--accent')).toBe(themeAccent(mode, palette));
        expect(colour(look, '--on-accent')).toBe(accentSurfaces(mode, palette).label);
        expect(colour(look, '--bg-editor')).toBe(accentSurfaces(mode, palette).content);
      });

      it('fits every accent preset to a readable label and link', () => {
        for (const preset of [{ id: 'theme', hex: themeAccent(mode, palette) }, ...ACCENT_PRESETS]) {
          const fitted = accentForMode(preset.hex, mode, palette);
          const extra = new Map([['--accent', fitted]]);
          expect(contrastRatio(colour(look, '--on-accent', undefined, extra), fitted), `${preset.id} label`).toBeGreaterThanOrEqual(4.5);
          for (const ground of CHROME) {
            const ratio = contrastRatio(colour(look, '--accent-fg', ground, extra), colour(look, ground));
            expect(ratio, `${preset.id} link on ${ground}`).toBeGreaterThanOrEqual(4.5);
            const on = contrastRatio(colour(look, '--toggle-on', ground, extra), colour(look, ground));
            expect(on, `${preset.id} button that is on, on ${ground}`).toBeGreaterThanOrEqual(3);
          }
        }
      });
    });
  }

  it('leaves the default accents untouched', () => {
    for (const mode of THEME_MODES) {
      expect(accentForMode(MODE_ACCENT[mode], mode)).toBe(MODE_ACCENT[mode]);
    }
    for (const palette of THEME_PALETTES) {
      const own = themeAccent(PALETTE_MODE[palette], palette);
      expect(accentForMode(own, PALETTE_MODE[palette], palette)).toBe(own);
    }
  });

  it('carries no other theme block', () => {
    const selectors = [...css.matchAll(/\n(:root\[data-theme[^\n{]*)\{/g)].map((m) => m[1]!.trim());
    expect(selectors).toEqual([":root[data-theme='light']"]);
  });

  it('carries one block per palette and no other (req-974)', () => {
    const selectors = [...css.matchAll(/\n([^\n{]*\[data-palette[^\n{]*)\{/g)].map((m) => m[1]!.trim()).filter((selector) => !selector.startsWith(VIVID));
    expect(selectors).toEqual(THEME_PALETTES.map((palette) => OWN_BLOCK[palette]));
  });
});
