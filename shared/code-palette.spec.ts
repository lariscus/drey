/**
 * The code palette's structure (req-361, req-500): the desktop stylesheet defines one `--code-<class>`
 * token per token class; the Markdown-syntax tokens of Source mode are roles of this palette, never
 * colours of their own. Contrast and colour-vision separation of both modes are
 * `shared/theme-contrast.spec.ts`. Lives under `shared/` for the Node runner.
 */
import { describe, expect, it } from 'vitest';
import { block, sheetText } from '../test-support/look/colours';

const CLASSES = [
  'keyword', 'string', 'number', 'constant', 'comment', 'function', 'type',
  'variable', 'property', 'operator', 'punctuation', 'tag', 'regex',
  'control', 'doc-comment', 'builtin', 'interface', 'field', 'parameter', 'namespace', 'attribute',
] as const;

/** Muted: each role added by req-976 reads as the class it was part of before. */
const MUTED_ALIASES: Readonly<Record<string, string>> = {
  control: 'keyword', 'doc-comment': 'comment', builtin: 'type', interface: 'type',
  field: 'property', parameter: 'variable', namespace: 'type', attribute: 'type',
};

/** The three blocks of the default set, Vivid: Dark on `:root`, then Light, then Washi. */
const NOT_MUTED = ":root:not([data-code-colours='muted'])";
const VIVID_BLOCKS = [NOT_MUTED, `${NOT_MUTED}[data-theme='light']`, `${NOT_MUTED}[data-palette='washi']`];

const MD_COLOURS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const CALLOUT_HUES = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'violet', 'pink'];
const SYNTAX_ROLES = ['heading', 'strong', 'emphasis', 'code', 'link', 'url', 'list', 'quote', 'meta', 'key', 'mark'];

const desktop = sheetText('src/styles.css');

describe('the code palette (req-361, req-500)', () => {
  it('defines every token class in the Dark mode', () => {
    const root = block(':root', desktop);
    for (const name of CLASSES) {
      expect(root.get(`--code-${name}`), name).toBeDefined();
    }
  });

  it('restates every token class in each block of the Vivid set, and aliases the new roles in Muted', () => {
    for (const selector of VIVID_BLOCKS) {
      const vivid = block(selector, desktop);
      for (const name of CLASSES) {
        expect(vivid.get(`--code-${name}`), `${selector} ${name}`).toBeDefined();
      }
    }
    const root = block(':root', desktop);
    for (const [role, parent] of Object.entries(MUTED_ALIASES)) {
      expect(root.get(`--code-${role}`), role).toBe(`var(--code-${parent})`);
    }
  });

  it('keeps Markdown syntax, coloured text and callout hues off the code palette: literals of their own per mode', () => {
    const owners: ReadonlyArray<readonly [string, Map<string, string>]> = [
      ['dark', block(':root', desktop)],
      ['light', block(":root[data-theme='light']", desktop)],
      ['washi', block(":root[data-palette='washi']", desktop)],
    ];
    const names = [
      ...SYNTAX_ROLES.map((role) => `--syn-${role}`),
      ...MD_COLOURS.map((hue) => `--md-${hue}`),
      ...CALLOUT_HUES.map((hue) => `--callout-${hue}`),
    ];
    for (const [look, own] of owners) {
      for (const name of names) {
        expect(own.get(name), `${look} ${name}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

});
