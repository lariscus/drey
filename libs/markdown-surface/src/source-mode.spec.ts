import { javascript } from '@codemirror/lang-javascript';
import { forceParsing, syntaxHighlighting } from '@codemirror/language';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

import { dreyEditorLook, dreyHighlightStyle, headingTypographyStyle } from './editor-theme';
import { markdownDialect, surfaceModeExtensions, type SurfaceMode } from './engine';
import { listMarkTag } from './markdown-extensions';
import { plainSource, sourceFrontmatterDecorations, sourceTheme } from './source-mode';

const DOC = [
  '---',
  'title: Demo',
  'tags:',
  '  - alpha',
  '---',
  '',
  '# Heading one',
  '',
  'Some **bold** and *italic* and ~~struck~~ text with `code`.',
  '',
  'A [link](https://example.org "Title") and <https://example.org>.',
  '',
  '- item',
  '- [ ] task',
  '1. first',
  '',
  '> quoted',
  '',
  '***',
  '',
  '| a | b |',
  '| - | - |',
  '| 1 | 2 |',
  '',
  '```js',
  'const x = 1;',
  '```',
  '',
  '![alt](image.png)',
  '',
].join('\n');

const live = { resolveImage: (): readonly string[] => [] };

/** The whole note parsed before a spec reads the DOM: the parser's own time budget runs out under load (D-195). */
function parsed(view: EditorView): EditorView {
  forceParsing(view, view.state.doc.length, Number.POSITIVE_INFINITY);
  return view;
}

/** The surface as both hosts build it: dialect, theme, heading typography, then the mode. */
function mount(mode: SurfaceMode, language: Extension = markdownDialect(), doc = DOC): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  return parsed(new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        language,
        dreyEditorLook,
        Prec.high(syntaxHighlighting(headingTypographyStyle)),
        surfaceModeExtensions(mode, live),
      ],
    }),
  }));
}

const textsOf = (view: EditorView, cls: string): string[] =>
  [...view.contentDOM.querySelectorAll(`.${cls}`)].map((el) => el.textContent ?? '');

const cssOf = (view: EditorView): string =>
  view.state
    .facet(EditorView.styleModule)
    .map((module) => module.getRules())
    .join('\n');

describe('Source mode is plain source (req-361)', () => {
  it('reads a whole parse on a machine too busy for any time budget (D-195)', () => {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000));
    const view = mount('source');
    vi.restoreAllMocks();
    expect(textsOf(view, 'cm-src-rule')).toContain('***');
    view.destroy();
  });

  it('marks the editor and tells the Markdown constructs apart by class', () => {
    const view = mount('source');
    expect(view.dom.classList.contains('cm-source')).toBe(true);
    expect(view.state.facet(plainSource)).toBe(true);

    expect(textsOf(view, 'cm-src-heading').join('')).toBe('# Heading one');
    expect(textsOf(view, 'cm-src-strong')).toEqual(expect.arrayContaining(['**', 'bold']));
    expect(textsOf(view, 'cm-src-emphasis')).toEqual(expect.arrayContaining(['italic']));
    expect(textsOf(view, 'cm-src-strike').join('')).toContain('struck');
    expect(textsOf(view, 'cm-src-code')).toEqual(expect.arrayContaining(['code']));
    expect(textsOf(view, 'cm-src-link').join('')).toContain('link');
    expect(textsOf(view, 'cm-src-url')).toEqual(expect.arrayContaining(['https://example.org', '"Title"']));
    expect(textsOf(view, 'cm-src-list')).toEqual(expect.arrayContaining(['-', '[ ]', '1.']));
    expect(textsOf(view, 'cm-src-quote').join('')).toContain('quoted');
    expect(textsOf(view, 'cm-src-rule')).toContain('***');
    expect(textsOf(view, 'cm-src-label')).toEqual(expect.arrayContaining(['js']));
    expect(textsOf(view, 'cm-src-mark')).toEqual(expect.arrayContaining(['`', '```', '[', '|']));
    view.destroy();
  });

  it('shows every character and renders nothing in its place', () => {
    const view = mount('source');
    const shown = [...view.contentDOM.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n');
    expect(shown).toBe(DOC);
    expect(view.contentDOM.querySelector('[contenteditable="false"], img, input, table, .cm-widgetBuffer')).toBeNull();
    view.destroy();
  });

  it('flattens size, weight, slant, typeface and decoration under its class only', () => {
    const view = mount('source');
    const rules = cssOf(view).split('\n');
    const flat = rules.find((rule) => rule.includes('.cm-source .cm-line *') && rule.includes('font:'));
    expect(flat).toMatch(/font:\s*inherit\s*!important/);
    expect(rules.find((rule) => rule.includes('.cm-source') && rule.includes('text-decoration'))).toMatch(
      /:not\(\.cm-spell-error\).*text-decoration:\s*none\s*!important/,
    );
    expect(rules.find((rule) => rule.includes('.cm-source') && rule.includes('.cm-scroller'))).toContain('var(--font-mono)');
    // Every rule of the look hangs on the Source class: no other mode can match it.
    const own = sourceTheme as unknown as readonly { value?: { getRules(): string } }[];
    const ownRules = own.flatMap((part) => part.value?.getRules?.().split('\n') ?? []);
    expect(ownRules.length).toBeGreaterThan(10);
    // (A code tab's `cm-code` shares the one typeface rule and nothing else.)
    expect(ownRules.every((rule) => rule.includes('.cm-source'))).toBe(true);
    expect(ownRules.filter((rule) => rule.includes('.cm-code'))).toHaveLength(1);
    view.destroy();
  });

  it('takes its colours from the tokens, never a literal', () => {
    const view = mount('source');
    const coloured = cssOf(view)
      .split('\n')
      .filter((rule) => rule.includes('.cm-source .cm-src-') && rule.includes('color:'));
    expect(coloured.length).toBeGreaterThan(10);
    for (const rule of coloured) {
      expect(rule).toMatch(/color:\s*(var\(--syn-[a-z]+, var\(--[a-z0-9-]+\)\)|inherit)/);
    }
    view.destroy();
  });

  it('colours the frontmatter by line, fence and key', () => {
    const view = mount('source');
    expect(textsOf(view, 'cm-src-fm-fence')).toEqual(['---', '---']);
    expect(textsOf(view, 'cm-src-fm-key')).toEqual(['title', 'tags']);
    expect(view.contentDOM.querySelectorAll('.cm-src-fm').length).toBe(5);
    expect(sourceFrontmatterDecorations(mount('source', markdownDialect(), '# no frontmatter\n').state).size).toBe(0);
    view.destroy();
  });

  it('leaves a fence to its own language and a code tab alone', () => {
    const view = mount('source');
    const codeLine = [...view.contentDOM.querySelectorAll('.cm-line')].find((line) => line.textContent === 'const x = 1;')!;
    expect(codeLine.querySelector('[class*="cm-src-"]')).toBeNull();

    const code = mount('source', javascript(), 'const x = 1; // note\n');
    expect(code.dom.classList.contains('cm-source')).toBe(false);
    expect(code.dom.classList.contains('cm-code')).toBe(true);
    expect(view.dom.classList.contains('cm-code')).toBe(false);
    expect(code.state.facet(plainSource)).toBe(false);
    expect(code.contentDOM.querySelector('[class*="cm-src-"]')).toBeNull();
    view.destroy();
    code.destroy();
  });

  it('follows the mode switch both ways', () => {
    for (const mode of ['live', 'view'] as const) {
      const view = mount(mode);
      expect(view.dom.classList.contains('cm-source')).toBe(false);
      expect(view.state.facet(plainSource)).toBe(false);
      expect(view.contentDOM.querySelector('[class*="cm-src-"]')).toBeNull();
      expect(cssOf(view)).not.toContain('.cm-source');
      view.destroy();
    }
  });

  it('keeps the list marker a syntax mark to every other style', () => {
    expect(dreyHighlightStyle.style([listMarkTag])).toBe(dreyHighlightStyle.style([t.processingInstruction]));
    expect(dreyHighlightStyle.style([listMarkTag])).not.toBeNull();
  });
});
