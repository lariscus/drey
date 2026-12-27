/**
 * Type-scale guard (req-462, and "the type scale as tokens", req-726): the chrome
 * has 14 px text (`--fs-text`), 14 px / 600 titles (`--fs-title`) and -- for a named list of secondary roles only --
 * 12 px (`--fs-small`), always in the quiet ink (`--text-4`; Mission Control's is `--text-3`, the Service window's
 * `--text-2`, req-730). Everywhere else the rule of req-462 stands: what is
 * secondary takes a quieter ink, never a smaller size, so every font-size below the text that is not one of the named
 * selectors fails here. Every `font-size` of every chrome stylesheet (a `.css` file, the `styles:` of a component, the
 * `font:` shorthand) is one of the tokens; `inherit`, `0` and `1em` pass. The content stylesheets listed below keep the
 * reading scale (the chat transcript, the ticket document, Mission Control's chat and note editor) and may use
 * `--fs-body/h2/h1` and sizes of their own; the removed tokens `--fs-xs/sm/md` and the plugin-local scales appear
 * nowhere. Nothing is written in `rem`: the root font size follows `--fs-text`, so a rem would grow with the chrome
 * text (req-460 found 9.8 px text that way; req-726 found a transcript that had slipped to 11.2 px). A line that has to
 * differ says why in a `/* guard: … *\/` comment. Who may
 * set a title, the small size or a shadow off the menu surface: `drey-lists.ts`, and what a line there needs. A menu or a
 * popover sits on `--bg-input` with the popover border, like every `.ctx-menu` (req-415).
 */
import { describe, expect, it } from 'vitest';
import { type CssRule, filesIn, linesThat, rulesIn, textOf, uncommented } from './files';
import { rows, table } from './lists';

const ROOTS = ['src', 'libs', 'apps', 'plugins'];
const CONTENT = rows('content');
const TITLES = table('titles');
const SMALL = table('small');
const OFF_THE_MENU_SURFACE = table('offTheMenuSurface');
const ON_THE_MENU_SURFACE = table('onTheMenuSurface');
const QUIET_INK = Object.entries(table('quietInk')).sort(([a], [b]) => b.length - a.length);

/** The quiet ink of a file: the one of the longest listed folder it lies in. */
function quietInkOf(file: string): string {
  const ink = QUIET_INK.find(([folder]) => file.startsWith(folder))?.[1];
  if (ink === undefined) {
    throw new Error(`no quiet ink is listed for ${file}`);
  }
  return ink;
}

const quietInk = (file: string): RegExp => new RegExp(`(?<![\\w-])color\\s*:\\s*var\\(${quietInkOf(file)}\\)\\s*;`);
const SMALL_SIZE = /(?<![\w-])font-size\s*:\s*var\(--fs-small\)\s*;/;
const POPOVER_SHADOW = /box-shadow\s*:\s*var\(--popover-shadow/;
const MENU_SURFACE = 'var(--bg-input)';

/** The selectors of the rules that set the title size. */
const titlesOf = (file: string): string[] => rulesIn(file).filter((rule) => /font-size\s*:\s*var\(--fs-title\)/.test(rule.body)).map((rule) => rule.selector);

/** The rules that set the small size. */
const smallOf = (file: string): CssRule[] => rulesIn(file).filter((rule) => SMALL_SIZE.test(rule.body));

/** The rules of a stylesheet that cast the popover shadow, with what they paint: nothing, when the surface comes from another rule. */
const castingPopoverShadow = (file: string): { readonly selector: string; readonly paints: readonly string[] }[] =>
  rulesIn(file)
    .filter((rule) => POPOVER_SHADOW.test(rule.body))
    .map((rule) => ({ selector: rule.selector.replace(/\s+/g, ' '), paints: [...rule.body.matchAll(/(?<![\w-])background(?:-color)?:\s*([^;]+);/g)].map((paint) => paint[1]!.trim()) }));

const onTheMenuSurface = (paints: readonly string[]): boolean => paints.length > 0 && paints.every((paint) => paint === MENU_SURFACE);

/** The declarations of the first rule with this whole selector; an empty string when there is none. */
const ruleBody = (file: string, selector: string): string => rulesIn(file).find((rule) => rule.whole === selector)?.body ?? '';

const FILES = filesIn(ROOTS, /\.(css|ts)$/);
const TEMPLATES = filesIn(ROOTS, /\.html$/);
const isContent = (file: string): boolean => CONTENT.some((pattern) => pattern.test(file));

const TOKEN = /^var\(--fs-(text|title|small)\)(\s*!important)?$/;
const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const PASS = /^(inherit|0|1em|initial)$/;

/** Every `font-size:` declaration of a file, with its line. */
function declarationsOf(file: string): { readonly line: number; readonly value: string; readonly text: string }[] {
  const out: { line: number; value: string; text: string }[] = [];
  textOf(file)
    .split('\n')
    .forEach((text, at) => {
      if (COMMENT.test(text) || /guard:/.test(text)) {
        return;
      }
      for (const m of text.matchAll(/(?<![\w-])font-size\s*:\s*([^;}\n]+)/g)) {
        out.push({ line: at + 1, value: m[1]!.trim(), text: text.trim() });
      }
    });
  return out;
}

describe('the chrome has two sizes, and 12 px for a named list (req-462, req-726)', () => {
  it('every font-size of a chrome stylesheet is --fs-text, --fs-title or --fs-small', () => {
    const bad: string[] = [];
    for (const file of FILES.filter((f) => !isContent(f))) {
      for (const d of declarationsOf(file)) {
        if (!TOKEN.test(d.value) && !PASS.test(d.value)) {
          bad.push(`${file}:${d.line}: ${d.text}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000); // the first test parses every stylesheet; under the full suite it outlasts 5 s

  it('the font shorthand of a chrome stylesheet takes its size from the tokens too', () => {
    const chrome = FILES.filter((f) => !isContent(f));
    const size = /(?<![\w-])font\s*:\s*(?:(?:italic|normal|bold|\d{3})\s+)*([^\s/;]+)/;
    expect(linesThat(chrome, (line) => !/^\s*(\/\/|\*)/.test(line) && !/guard:/.test(line) && /\d(px|rem|pt)/.test(size.exec(line)?.[1] ?? ''))).toEqual([]);
  });

  it('a TypeScript style object of the app names the tokens or a relative size', () => {
    const code = FILES.filter((f) => /^(src\/app|plugins\/[a-z]+\/renderer)\//.test(f) && !isContent(f) && f.endsWith('.ts'));
    const size = /fontSize\s*:\s*'([^']+)'/;
    expect(linesThat(code, (line) => size.test(line) && !/^(var\(--fs-(text|title)\)|[\d.]+em)$/.test(size.exec(line)![1]!) && !/guard:/.test(line))).toEqual([]);
  });

  it('the removed tokens and the old local scales are used nowhere', () => {
    expect(linesThat(FILES, (line) => /var\(--fs-(xs|sm|md)\)|var\(--set-fs-|var\(--ph-(1[0-4]|1[6-9]|2\d)\)/.test(line))).toEqual([]);
  });

  it('only the title of a panel or a page is a title size: a group head or a section head inside a panel stays the text size (req-469)', () => {
    const bad: string[] = [];
    for (const file of FILES.filter((f) => !isContent(f))) {
      const allowed = TITLES[file] ?? [];
      for (const selector of titlesOf(file)) {
        if (!allowed.includes(selector)) {
          bad.push(`${file}: ${selector}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('every listed title is still a title: the list names no selector that has gone', () => {
    const gone: string[] = [];
    for (const [file, selectors] of Object.entries(TITLES)) {
      const found = titlesOf(file);
      for (const selector of selectors) {
        if (!found.includes(selector)) {
          gone.push(`${file}: ${selector}`);
        }
      }
    }
    expect(gone).toEqual([]);
  });

  it('only a named secondary role is 12 px, and each of them sits in the quiet ink (req-726)', () => {
    const bad: string[] = [];
    for (const file of FILES.filter((f) => !isContent(f))) {
      const allowed = SMALL[file] ?? [];
      for (const { selector, line, body } of smallOf(file)) {
        if (!allowed.includes(selector)) {
          bad.push(`${file}:${line}: ${selector} is not one of the named --fs-small roles`);
        } else if (!quietInk(file).test(body)) {
          bad.push(`${file}:${line}: ${selector} sets --fs-small without the quiet ink (color: var(${quietInkOf(file)}))`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('--fs-small is only ever the whole value of a font-size, and every listed role is still there', () => {
    const bad: string[] = [];
    for (const [file, selectors] of Object.entries(SMALL)) {
      // The one stylesheet that defines the token names it once more than it uses it.
      const css = uncommented(textOf(file)).replace(file === 'src/styles.css' ? /--fs-small\s*:/ : /$^/, '');
      const mentions = css.match(/--fs-small/g)?.length ?? 0;
      const declarations = css.match(new RegExp(SMALL_SIZE.source, 'g'))?.length ?? 0;
      // Not in a shorthand, a calc() or another property; the token itself is defined once, in the base sheet.
      if (mentions !== declarations) {
        bad.push(`${file}: ${mentions} mentions of --fs-small, ${declarations} font-size declarations`);
      }
      const found = smallOf(file).map((rule) => rule.selector);
      for (const selector of selectors) {
        if (!found.includes(selector)) {
          bad.push(`${file}: ${selector} has gone`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('only what floats casts a shadow, and through a token: no stylesheet carries a literal offset shadow (req-492)', () => {
    // `box-shadow: 0 8px 24px rgb(...)` is a copy of a theme's shadow. A ring or a glow (`0 0 N`) and `inset` are
    // not an offset; the values live in `--popover-shadow` / `--dialog-shadow` (and Mission Control's sheet and drawer).
    const layer = /(?:^|,)\s*(inset\s+)?(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+[\d.]+px/g;
    const bad: string[] = [];
    for (const file of FILES.filter((f) => f.endsWith('.css'))) {
      const text = textOf(file);
      for (const match of text.matchAll(/box-shadow:\s*([^;{}]+);/g)) {
        const value = match[1] ?? '';
        for (const part of value.matchAll(layer)) {
          if (part[1] === undefined && (parseFloat(part[2] ?? '0') !== 0 || parseFloat(part[3] ?? '0') !== 0)) {
            bad.push(`${file}: box-shadow: ${value.trim().replace(/\s+/g, ' ')}`);
            break;
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('the chrome is set in the UI sans: no chrome stylesheet names the serif face (req-470)', () => {
    const chrome = FILES.filter((f) => !isContent(f));
    expect(linesThat(chrome, (line) => /var\(--font-serif\)|Newsreader/.test(line) && !COMMENT.test(line) && !/--font-serif:/.test(line) && !/guard:/.test(line))).toEqual([]);
  });

  it('every token sheet defines the three chrome sizes, and only content uses the reading sizes', () => {
    for (const [file, { sizes }] of Object.entries(table('sheets'))) {
      const sheet = textOf(file);
      for (const [at, name] of ['text', 'title', 'small'].entries()) {
        const value = new RegExp(`--fs-${name}:\\s*([^\\n]*)`).exec(sheet)?.[1] ?? '';
        expect(value.startsWith(sizes[at]!), `${file} --fs-${name}: ${value}`).toBe(true);
      }
      expect(sheet, file).not.toMatch(/--fs-(xs|sm|md):/);
    }
    const chrome = FILES.filter((f) => !isContent(f) && !rows('readingSizes').includes(f));
    expect(linesThat(chrome, (line) => /var\(--fs-(body|h2|h1)\)/.test(line) && !COMMENT.test(line))).toEqual([]);
  });

  it('nothing is written in rem (req-460, req-726)', () => {
    // A rem stands for the root font size: with the root at 14 px it would move every time the chrome text moves,
    // and a text in rem shrinks below the scale unnoticed (the run transcript sat at 0.86rem, 11.2 px).
    const bad: string[] = [];
    for (const file of [...FILES, ...TEMPLATES]) {
      uncommented(textOf(file))
        .split('\n')
        .forEach((text, index) => {
          if (/[\d.]+rem\b/.test(text)) {
            bad.push(`${file}:${index + 1}: ${text.trim()}`);
          }
        });
    }
    expect(bad).toEqual([]);
  });

});

describe('what floats sits on the menu surface (req-415, req-492, D-167)', () => {
  // The desk's stylesheets and style strings. Mission Control and the Service window keep their own tokens.
  const DESKTOP = FILES.filter((f) => /^(src|plugins)\//.test(f));

  it('a rule that casts the popover shadow paints the menu surface in the same rule, unless it is one of the listed surfaces', () => {
    const bad: string[] = [];
    for (const file of DESKTOP) {
      const listed = OFF_THE_MENU_SURFACE[file] ?? [];
      for (const { selector, paints } of castingPopoverShadow(file)) {
        if (!onTheMenuSurface(paints) && !listed.includes(selector)) {
          bad.push(`${file}: ${selector} casts the popover shadow on ${paints.join(' / ') || 'no background of its own'}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);

  it('every listed surface is still off the menu surface: none has moved onto it or gone', () => {
    const stale: string[] = [];
    for (const [file, selectors] of Object.entries(OFF_THE_MENU_SURFACE)) {
      const found = castingPopoverShadow(file);
      for (const selector of selectors) {
        const rule = found.find((entry) => entry.selector === selector);
        if (rule === undefined || onTheMenuSurface(rule.paints)) {
          stale.push(`${file}: ${selector}`);
        }
      }
    }
    expect(stale).toEqual([]);
  });

  it('the menus and popovers req-734 and D-170 moved keep the make: the surface, the popover border, the radius of what floats, entries that hover a clear step above and separators that show', () => {
    const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const bad: string[] = [];
    for (const [file, { surface, hover, lines }] of Object.entries(ON_THE_MENU_SURFACE)) {
      for (const selector of surface) {
        const body = ruleBody(file, selector);
        if (body === '') {
          bad.push(`${file}: ${selector} has gone`);
          continue;
        }
        // The whole declaration, so that a shorthand or a second background cannot slip past.
        for (const [property, value] of [['background', MENU_SURFACE], ['border', '1px solid var(--popover-border)'], ['border-radius', 'var(--radius-card)']]) {
          if (!new RegExp(`(?:^|[;\\s])${property}:\\s*${escaped(value!)};`).test(body)) {
            bad.push(`${file}: ${selector} does not set ${property}: ${value}`);
          }
        }
      }
      for (const [selectors, pattern] of [
        [hover, /(?<![\w-])background:\s*var\(--hover-bg-strong\);/],
        [lines, /(?<![\w-])(?:background|border(?:-top)?):\s*(?:1px solid )?var\(--divider-faint\);/],
      ] as const) {
        for (const selector of selectors) {
          const body = ruleBody(file, selector);
          if (body === '') {
            bad.push(`${file}: ${selector} has gone`);
          } else if (!pattern.test(body)) {
            bad.push(`${file}: ${selector} does not paint ${pattern}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);
});
