/**
 * What the spacing guard reads (req-729). Pure: it takes the text of a
 * stylesheet (or of a component's `styles:` string) and counts the literal pixel values of its `padding`, `margin` and
 * `gap` declarations. The guard (`spacing-scale.spec.ts`) holds those counts against the baseline.
 *
 * - A value is counted per component of the declaration: `padding: 8px 10px` is one value on the list and one off it.
 * - **On the list** is a positive whole `4px`, `8px`, `12px`, `16px`, `24px`, `32px` or `48px` -- always written as
 *   `var(--space-N)`; none is left in the tree.
 * - **Off the list** is every other non-zero pixel literal: `6px`, `10px`, `5.2px`, a negative margin (`-4px`, which
 *   compensates a particular padding and is changed with it), and any pixel inside `calc()` or a `var()` fallback.
 * - Passing without being counted: `0` and `0px`, `auto` and the other keywords, `var(...)` without a pixel literal,
 *   and values in `em`, `%`, `vh` and the like (they are relative, not a step of the grid).
 * - Not read: comments, a line carrying a `guard:` comment, `.html` templates (inline `style` attributes), the quoted
 *   values of a TypeScript style object (`padding: '6px'`) and `inset`, `scroll-padding` and the other properties.
 */

export const SPACING_STEPS: readonly number[] = [4, 8, 12, 16, 24, 32, 48];

export interface SpacingCount {
  readonly onList: number;
  readonly offList: number;
}

export interface SpacingHit {
  readonly line: number;
  readonly text: string;
  readonly onList: boolean;
}

const DECLARATION =
  /(?<![\w-])(?:(?:padding|margin)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?|gap|row-gap|column-gap)\s*:\s*([^;}\n]+)/g;
const COMPONENT = /(?:[^\s(]|\([^)]*\))+/g;
const PIXEL = /(?<![\w.])-?\d*\.?\d+px/g;
const WHOLE_PIXEL = /^(\d+)px$/;

/** The text with its comments blanked out; newlines stay, so a line number of the result is a line of the file. */
function uncommented(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\/|(?<![:'"\w])\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, ' '));
}

/** Every literal pixel value of the padding, margin and gap declarations of a text. */
export function spacingHitsOf(text: string): SpacingHit[] {
  const original = text.replace(/\r\n/g, '\n').split('\n');
  const source = uncommented(text);
  const hits: SpacingHit[] = [];
  for (const declaration of source.matchAll(DECLARATION)) {
    const line = source.slice(0, declaration.index).split('\n').length;
    if (/guard:/.test(original[line - 1] ?? '')) {
      continue;
    }
    const value = (declaration[1] ?? '').replace(/!important/, '').trim();
    if (/^['"`]/.test(value)) {
      continue; // a quoted value is a TypeScript style object, not a stylesheet
    }
    for (const component of value.match(COMPONENT) ?? []) {
      const whole = WHOLE_PIXEL.exec(component);
      if (whole !== null) {
        const px = Number(whole[1]);
        if (px !== 0) {
          hits.push({ line, text: component, onList: SPACING_STEPS.includes(px) });
        }
        continue;
      }
      for (const literal of component.match(PIXEL) ?? []) {
        if (parseFloat(literal) !== 0) {
          hits.push({ line, text: literal, onList: false });
        }
      }
    }
  }
  return hits;
}

export function countSpacing(text: string): SpacingCount {
  const hits = spacingHitsOf(text);
  const onList = hits.filter((hit) => hit.onList).length;
  return { onList, offList: hits.length - onList };
}
